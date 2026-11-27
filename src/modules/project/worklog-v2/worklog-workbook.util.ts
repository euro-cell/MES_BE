import * as ExcelJS from 'exceljs';
import { WorklogField } from '../../../common/entities/worklog-template/worklog-field.entity';
import { WorklogTemplateMapping } from '../../../common/entities/worklog-template/worklog-template-mapping.entity';
import { WorklogFieldType } from '../../../common/enums/worklog.enum';
import { isEmptyValue, toRows, WorklogValues } from './worklog-form.util';

export interface WorklogSheetInput {
  /** 양식 원본 파일 */
  buffer: Buffer;
  mappings: Pick<WorklogTemplateMapping, 'fieldKey' | 'sheet' | 'cell' | 'repeatIndex'>[];
  fields: Pick<WorklogField, 'key' | 'type' | 'groupKey'>[];
  values: WorklogValues;
  equipmentNames: Map<number, string>;
  sheetName: string;
}

async function loadWorkbook(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  return workbook;
}

function toCellValue(type: WorklogFieldType, value: unknown, equipmentNames: Map<number, string>): ExcelJS.CellValue {
  switch (type) {
    case WorklogFieldType.NUMBER:
      return Number(value);
    case WorklogFieldType.DATE:
      return new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    case WorklogFieldType.CHECK:
      return value ? '√' : '';
    case WorklogFieldType.EQUIPMENT:
      return equipmentNames.get(Number(value)) ?? '';
    default:
      return String(value);
  }
}

/** 매칭대로 값을 기입한다. 값이 없는 칸의 기존 문구와 수식 칸은 건드리지 않는다. */
function fillCells(workbook: ExcelJS.Workbook, input: WorklogSheetInput) {
  for (const mapping of input.mappings) {
    const field = input.fields.find((f) => f.key === mapping.fieldKey);
    const cell = workbook.getWorksheet(mapping.sheet)?.getCell(mapping.cell);
    if (!field || !cell || cell.type === ExcelJS.ValueType.Formula) continue;

    const value = field.groupKey ? toRows(input.values[field.groupKey])[mapping.repeatIndex ?? 0]?.[field.key] : input.values[field.key];
    if (isEmptyValue(value)) continue;

    cell.value = toCellValue(field.type, value, input.equipmentNames);
    if (field.type === WorklogFieldType.DATE && !cell.numFmt) {
      // 스타일 객체는 여러 칸이 공유하므로 복사해서 바꾼다.
      cell.style = { ...cell.style, numFmt: 'yyyy-mm-dd' };
    }
  }
}

const quoteSheet = (name: string) => `'${name.replace(/'/g, "''")}'!`;

function renameInFormula(formula: string, from: string, to: string) {
  return formula.split(quoteSheet(from)).join(quoteSheet(to)).split(`${from}!`).join(quoteSheet(to));
}

/** 시트 이름을 바꾸고, 자기 시트를 참조하는 수식도 함께 바꾼다. 계산 결과는 Excel이 다시 계산한다. */
function renameSheet(sheet: ExcelJS.Worksheet, name: string) {
  const previous = sheet.name;
  const formulas: { cell: ExcelJS.Cell; formula: string }[] = [];
  // 공유 수식은 기준 칸이 바뀌기 전에 모두 읽어 일반 수식으로 바꾼다.
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      if (cell.type === ExcelJS.ValueType.Formula && cell.formula) formulas.push({ cell, formula: cell.formula });
    });
  });
  for (const { cell, formula } of formulas) cell.value = { formula: renameInFormula(formula, previous, name) };
  sheet.name = name;
}

function copySheet(source: ExcelJS.Worksheet, sourceBook: ExcelJS.Workbook, target: ExcelJS.Workbook) {
  const sheet = target.addWorksheet(source.name, {
    properties: source.properties,
    pageSetup: { ...source.pageSetup },
    views: source.views,
    headerFooter: source.headerFooter,
  });

  for (let index = 1; index <= source.columnCount; index++) {
    const from = source.getColumn(index);
    const to = sheet.getColumn(index);
    if (from.width !== undefined) to.width = from.width;
    if (from.hidden) to.hidden = true;
  }

  const merges: string[] = (source.model as { merges?: string[] }).merges ?? [];
  source.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const targetRow = sheet.getRow(rowNumber);
    if (row.height !== undefined) targetRow.height = row.height;
    if (row.hidden) targetRow.hidden = true;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const copy = targetRow.getCell(colNumber);
      // 병합 영역의 하위 칸은 값 없이 서식만 복사한다.
      if (!cell.isMerged || cell.master.address === cell.address) copy.value = cell.value;
      copy.style = structuredClone(cell.style);
    });
  });
  // 칸별 테두리를 유지하며 병합한다.
  const merger = sheet as unknown as { mergeCellsWithoutStyle: (range: string) => void };
  for (const range of merges) merger.mergeCellsWithoutStyle(range);

  for (const image of source.getImages()) {
    const media = sourceBook.getImage(Number(image.imageId));
    const imageId = target.addImage({ buffer: media.buffer, extension: media.extension });
    sheet.addImage(imageId, image.range);
  }

  const extra = source as unknown as { conditionalFormattings: unknown[]; dataValidations: { model: object } };
  const copied = sheet as unknown as typeof extra;
  copied.conditionalFormattings = structuredClone(extra.conditionalFormattings);
  copied.dataValidations.model = structuredClone(extra.dataValidations.model);
}

/** ExcelJS는 너비 9인 열을 기본값으로 보고 저장하지 않으므로, 표시가 같은 값으로 바꾼다. */
function keepDefaultLikeWidths(sheet: ExcelJS.Worksheet) {
  for (let index = 1; index <= sheet.columnCount; index++) {
    const column = sheet.getColumn(index);
    if (column.width === 9) column.width = 9.001;
  }
}

/**
 * 작업일지별 시트를 한 파일로 만든다. 각 시트는 자기 버전의 양식을 사용한다.
 * 첫 작업일지의 양식 파일을 바탕으로 하고, 나머지는 시트 단위로 복사한다.
 * 매칭이 있는 시트만 포함하며, 한 작업일지가 여러 시트를 쓰면 이름 뒤에 번호를 붙인다.
 */
export async function buildWorklogWorkbook(inputs: WorklogSheetInput[]): Promise<Buffer> {
  const prepared: { workbook: ExcelJS.Workbook; sheets: ExcelJS.Worksheet[] }[] = [];
  const usedNames = new Set<string>();

  for (const [index, input] of inputs.entries()) {
    const workbook = await loadWorkbook(input.buffer);
    fillCells(workbook, input);

    const mapped = new Set(input.mappings.map((m) => m.sheet));
    const sheets = workbook.worksheets.filter((s) => mapped.has(s.name));
    for (const sheet of workbook.worksheets.filter((s) => !mapped.has(s.name))) workbook.removeWorksheet(sheet.id);

    // 최종 이름과 겹치지 않도록 먼저 임시 이름으로 바꾼다.
    sheets.forEach((sheet, order) => renameSheet(sheet, `tmp${index}_${order}`));
    sheets.forEach((sheet) => {
      let name = input.sheetName;
      for (let n = 2; usedNames.has(name); n++) name = `${input.sheetName}_${n}`;
      usedNames.add(name);
      renameSheet(sheet, name);
    });
    prepared.push({ workbook, sheets });
  }

  const [first, ...rest] = prepared;
  const result = first.workbook;
  for (const { workbook, sheets } of rest) {
    for (const sheet of sheets) copySheet(sheet, workbook, result);
  }

  result.worksheets.forEach(keepDefaultLikeWidths);
  // 제거하거나 이름을 바꾼 시트를 가리키는 이름정의는 남기지 않는다. 인쇄 영역은 시트 설정에 있다.
  result.definedNames.model = [];
  result.calcProperties.fullCalcOnLoad = true;
  return Buffer.from(await result.xlsx.writeBuffer());
}
