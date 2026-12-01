/// <reference types="jest" />
/* 목 저장소는 타입을 느슨하게 둔다. */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await */
import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { WorklogFieldType as Type, WorklogTemplateStatus } from '../../../common/enums/worklog.enum';
import { WorklogV2Service } from './worklog-v2.service';
import { buildFormSections } from './worklog-form.util';
import { validateValues } from './worklog-values.util';
import { buildWorklogWorkbook, WorklogSheetInput } from './worklog-workbook.util';

let nextId = 1;
const field = (key: string, type = Type.TEXT, extra: object = {}): any => ({
  id: nextId++,
  displayOrder: nextId,
  key,
  label: key,
  type,
  unit: null,
  section: '기본',
  required: false,
  options: null,
  isSystem: false,
  isHidden: false,
  groupKey: null,
  ...extra,
});
const mapping = (fieldKey: string, cell: string, repeatIndex: number | null = null) => ({
  fieldKey,
  sheet: '양식',
  cell,
  repeatIndex,
});

const fields = [
  field('manufactureDate', Type.DATE, { required: true }),
  field('projectNo'),
  field('worker', Type.TEXT, { required: true }),
  field('line', Type.TEXT, { required: true }),
  field('shift', Type.TEXT, { required: true }),
  field('productionLot', Type.TEXT, { required: true }),
  field('plant', Type.EQUIPMENT),
  field('viscosity', Type.NUMBER),
  field('startTime', Type.TIME),
  field('checked', Type.CHECK),
  field('grade', Type.SELECT, { options: ['A', 'B'] }),
  field('old', Type.TEXT, { isHidden: true }),
  field('unmapped'),
  field('materialName', Type.TEXT, { groupKey: 'materials', section: '자재' }),
  field('amount', Type.NUMBER, { groupKey: 'materials', section: '자재', required: true }),
];
const groups: any[] = [{ key: 'materials', label: '자재', maxCount: 5 }];
const mappings = [
  mapping('manufactureDate', 'A1'),
  mapping('projectNo', 'B1'),
  mapping('worker', 'C1'),
  mapping('line', 'D1'),
  mapping('shift', 'E1'),
  mapping('productionLot', 'F1'),
  mapping('plant', 'G1'),
  mapping('viscosity', 'A2'),
  mapping('startTime', 'B2'),
  mapping('checked', 'C2'),
  mapping('grade', 'D2'),
  mapping('old', 'E2'),
  mapping('materialName', 'A4', 0),
  mapping('materialName', 'A5', 1),
  mapping('amount', 'B4', 0),
  mapping('amount', 'B5', 1),
];

const base = { manufactureDate: '2026-11-27', worker: '홍길동', line: 'L1', shift: '1', productionLot: 'B-001' };
const sections = () => buildFormSections(fields, groups, mappings);
const formKeys = (list: ReturnType<typeof sections>) => list.flatMap((s) => s.fields).map((f) => f.key);

describe('폼 정의', () => {
  it('매칭된 필드만 포함하고 숨김 필드는 제외한다', () => {
    const result = sections();

    expect(formKeys(result)).not.toContain('unmapped');
    expect(formKeys(result)).not.toContain('old');
    expect(result[0].fields.find((f) => f.key === 'projectNo')?.readonly).toBe(true);
  });

  it('값이 있는 숨김 필드는 읽기 전용으로 포함한다', () => {
    const result = buildFormSections(fields, groups, mappings, { old: '이전 값' });

    expect(result[0].fields.find((f) => f.key === 'old')).toMatchObject({ readonly: true });
  });

  it('반복 블록의 최대 행 수는 매칭된 칸까지다', () => {
    const group = sections().find((s) => s.name === '자재')!.groups[0];

    expect(group).toMatchObject({ key: 'materials', maxCount: 2 });
    expect(group.fields.map((f) => f.repeatIndexes)).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });
});

describe('저장 검증', () => {
  it('타입을 변환하고 빈 값과 끝의 빈 행을 제거한다', () => {
    const { values, errors, equipmentIds } = validateValues(sections(), {
      ...base,
      projectNo: '무시',
      plant: 3,
      viscosity: '3200',
      startTime: '09:30',
      checked: false,
      grade: '',
      materials: [{}, { amount: 5 }],
    });

    expect(errors).toEqual([]);
    expect(equipmentIds).toEqual([3]);
    expect(values).toEqual({ ...base, plant: 3, viscosity: 3200, startTime: '09:30', checked: false, materials: [{}, { amount: 5 }] });
  });

  it.each([
    ['필수 누락', { worker: '' }, 'worker: 필수 입력 항목입니다.'],
    ['숫자', { viscosity: 'abc' }, 'viscosity: 숫자를 입력해주세요.'],
    ['날짜', { manufactureDate: '2026-02-30' }, 'manufactureDate: 날짜 형식'],
    ['시간', { startTime: '25:00' }, 'startTime: 시간 형식'],
    ['체크', { checked: 'yes' }, 'checked: 체크 값'],
    ['선택', { grade: 'C' }, 'grade: 선택 항목에 없는 값'],
    ['설비', { plant: '믹서' }, 'plant: 설비를 선택'],
    ['길이', { shift: 'x'.repeat(21) }, 'shift: 20자 이내'],
    ['모르는 항목', { nope: 1 }, '이 양식에 없는 항목입니다: nope'],
    ['행 초과', { materials: [{}, {}, {}] }, '최대 2행'],
    ['행 필수', { materials: [{ materialName: 'NMP' }] }, '자재 1행 amount: 필수'],
    ['행의 모르는 항목', { materials: [{ nope: 1 }] }, '자재 1행: 이 양식에 없는 항목'],
  ])('%s', (_, patch, expected) => {
    const { errors } = validateValues(sections(), { ...base, ...patch });

    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(expected);
  });

  it('읽기 전용 값은 기존 값을 유지한다', () => {
    const existing = { old: '이전 값' };
    const form = buildFormSections(fields, groups, mappings, existing);

    expect(validateValues(form, { ...base, old: '변경' }, existing).values.old).toBe('이전 값');
  });
});

describe('작업일지 서비스', () => {
  const templates = [
    { id: 1, processCode: 'binder', version: 1, status: WorklogTemplateStatus.RETIRED },
    { id: 2, processCode: 'binder', version: 2, status: WorklogTemplateStatus.ACTIVE },
  ];
  const project = { id: 7, name: 'P-7', plan: { template: { items: [{ processCodes: ['binder'] }] } } };

  const createService = (stored?: any) => {
    const saved: any[] = [];
    const matches = (row: any, where: any) => Object.entries(where).every(([k, v]) => row[k] === v);
    const worklogRepo = {
      create: (data: object) => ({ ...data }),
      save: async (w: any) => {
        w.id ??= 11;
        saved.push(w);
        return w;
      },
      findOne: async () => {
        const row = saved.at(-1) ?? stored;
        return row ? { ...row, project, template: templates.find((t) => t.id === row.templateId) } : null;
      },
    };
    const templateRepo = { findOne: async ({ where }: any) => templates.find((t) => matches(t, where)) ?? null };
    const list = (rows: unknown[]) => ({ find: async () => rows });
    const service = new WorklogV2Service(
      worklogRepo as any,
      { findOne: async () => project } as any,
      {} as any,
      list(fields) as any,
      list(groups) as any,
      templateRepo as any,
      { find: async ({ where }: any) => (where.templateId === 1 ? mappings.slice(0, 6) : mappings) } as any,
      { count: async () => 0 } as any,
    );
    return { service, saved };
  };

  it('신규 폼과 저장은 active 버전을 쓰고 컬럼과 data를 나눈다', async () => {
    const { service, saved } = createService();

    expect((await service.getForm({ projectId: 7, processCode: 'binder' })).version).toBe(2);

    const dto: any = { projectId: 7, processCode: 'binder', templateId: 1, values: { ...base, viscosity: 3200 } };
    await service.create(dto, '작성자');

    expect(saved[0]).toMatchObject({ templateId: 2, worker: '홍길동', productionLot: 'B-001', plant: null, createdBy: '작성자' });
    expect(saved[0].data).toEqual({ viscosity: 3200 });
  });

  it('수정 폼과 저장은 작성 당시 버전을 따른다', async () => {
    const { service, saved } = createService({ id: 11, templateId: 1, processCode: 'binder', data: {}, ...base });

    const form = await service.getForm({ worklogId: 11 });
    expect(form.version).toBe(1);
    expect(formKeys(form.sections)).not.toContain('viscosity');

    await expect(service.update(11, { values: { ...base, viscosity: 1 } }, null)).rejects.toThrow(BadRequestException);
    expect(saved).toHaveLength(0);
  });

  it('한 항목에 연결한 여러 공정을 공정 마스터 순서로 보여준다', async () => {
    const items = [
      { order: 2, types: [], processCodes: ['coating'] },
      { order: 1, types: ['Anode'], processCodes: ['slurry', 'binder'] },
      { order: 3, types: [], processCodes: null },
    ];
    const masters = ['binder', 'slurry', 'coating'].map((code) => ({ code, name: code }));
    const service = new WorklogV2Service(
      {} as any,
      { findOne: async () => ({ name: 'P-7', plan: { template: { formFactor: '원통형', items } } }) } as any,
      { find: async () => masters } as any,
      {} as any,
      {} as any,
      { find: async () => [] } as any,
      {} as any,
      {} as any,
    );

    const { processes } = await service.getProjectProcesses(7);

    expect(processes.map((p) => [p.code, p.types])).toEqual([
      ['binder', ['Anode']],
      ['slurry', ['Anode']],
      ['coating', []],
    ]);
  });

  it('없는 설비와 프로젝트에 없는 공정은 거부한다', async () => {
    const { service } = createService();

    await expect(service.create({ projectId: 7, processCode: 'binder', values: { ...base, plant: 99 } }, null)).rejects.toThrow(
      '존재하지 않는 설비',
    );
    await expect(service.getForm({ projectId: 7, processCode: 'press' })).rejects.toThrow('없는 공정');
  });
});

describe('Excel 내보내기', () => {
  const buildTemplate = async (title: string, color: string) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('양식');
    sheet.getCell('H1').value = title;
    sheet.getCell('H1').style = { fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: color } } };
    sheet.getCell('A4').value = '인쇄 문구';
    sheet.getCell('A5').value = '남는 문구';
    sheet.getCell('H2').value = { formula: "'양식'!A2*2", result: 0 };
    sheet.mergeCells('H3:I3');
    sheet.getColumn(8).width = 33;
    // ExcelJS 기본값과 같은 너비도 유지되어야 한다. (원본 파일에 기록되도록 다른 속성을 함께 둔다)
    sheet.getColumn(9).width = 9;
    sheet.getColumn(9).outlineLevel = 1;
    sheet.getRow(1).height = 40;
    workbook.addWorksheet('설명');
    return Buffer.from(await workbook.xlsx.writeBuffer());
  };
  const input = async (title: string, color: string, extra: Partial<WorklogSheetInput> = {}): Promise<WorklogSheetInput> => ({
    buffer: await buildTemplate(title, color),
    fields,
    mappings: [...mappings, mapping('viscosity', 'H2')],
    equipmentNames: new Map([[3, '믹서 1호']]),
    sheetName: '261127',
    values: {
      ...base,
      projectNo: 'P-7',
      plant: 3,
      viscosity: 3200,
      startTime: '09:30',
      checked: true,
      materials: [{ materialName: 'NMP', amount: 100 }, { amount: 7 }],
    },
    ...extra,
  });
  const load = async (buffer: Buffer) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    return workbook;
  };

  it('매칭대로 값을 기입하고 빈 값의 문구와 수식 칸은 유지한다', async () => {
    const workbook = await load(await buildWorklogWorkbook([await input('v1', 'FFFFFF00')]));

    expect(workbook.worksheets.map((s) => s.name)).toEqual(['261127']);
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('A1').value).toEqual(new Date('2026-11-27T00:00:00Z'));
    expect(['B1', 'G1', 'A2', 'B2', 'C2'].map((c) => sheet.getCell(c).value)).toEqual(['P-7', '믹서 1호', 3200, '09:30', '√']);
    expect(['A4', 'B4', 'A5', 'B5'].map((c) => sheet.getCell(c).value)).toEqual(['NMP', 100, '남는 문구', 7]);
    expect(sheet.getCell('H2').formula).toBe("'261127'!A2*2");
  });

  it('버전이 다른 작업일지를 한 파일로 만들고 각 시트는 자기 양식을 유지한다', async () => {
    const second = await input('v2', 'FF00FF00', { values: { ...base, worker: '김철수' } });

    const workbook = await load(await buildWorklogWorkbook([await input('v1', 'FFFFFF00'), second]));

    expect(workbook.worksheets.map((s) => s.name)).toEqual(['261127', '261127_2']);
    const [first, copied] = workbook.worksheets;
    expect([first.getCell('H1').value, copied.getCell('H1').value]).toEqual(['v1', 'v2']);
    expect((first.getCell('H1').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FFFFFF00');
    expect((copied.getCell('H1').fill as ExcelJS.FillPattern).fgColor?.argb).toBe('FF00FF00');
    expect(copied.getCell('C1').value).toBe('김철수');
    expect(copied.getCell('I3').master.address).toBe('H3');
    expect(copied.getColumn(8).width).toBe(33);
    expect([first.getColumn(9).width, copied.getColumn(9).width].map((w) => Math.round(w!))).toEqual([9, 9]);
    expect(copied.getRow(1).height).toBe(40);
    expect(copied.getCell('H2').formula).toBe("'261127_2'!A2*2");
  });
});
