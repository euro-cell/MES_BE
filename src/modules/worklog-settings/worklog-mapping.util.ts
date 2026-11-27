import { parseAddress, toAddress, PreviewSheet } from './worklog-sheet.util';

export interface MappingInput {
  fieldKey: string;
  sheet: string;
  cell: string;
  repeatIndex?: number | null;
}

export interface SystemFieldRef {
  key: string;
  label: string;
}

/** 첫 블록 매칭을 행 간격만큼 내려 repeatIndex(0부터)별 매핑을 만든다. */
export function expandGroupMappings(firstBlock: MappingInput[], repeatCount: number, rowOffset: number): Required<MappingInput>[] {
  return Array.from({ length: repeatCount }, (_, repeatIndex) =>
    firstBlock.map(({ fieldKey, sheet, cell }) => {
      const { row, col } = parseAddress(cell);
      return { fieldKey, sheet, cell: toAddress({ row: row + rowOffset * repeatIndex, col }), repeatIndex };
    }),
  ).flat();
}

/** 활성화 검증. 실패 사유 목록을 반환하며 빈 배열이면 통과 */
export function validateMappings(mappings: MappingInput[], systemFields: SystemFieldRef[], sheets: PreviewSheet[]): string[] {
  const errors: string[] = [];

  const mappedKeys = new Set(mappings.map((m) => m.fieldKey));
  for (const field of systemFields) {
    if (!mappedKeys.has(field.key)) errors.push(`시스템 필드가 매칭되지 않았습니다: ${field.label} (${field.key})`);
  }

  const usedCells = new Map<string, string[]>();
  for (const { fieldKey, sheet: sheetName, cell } of mappings) {
    const address = cell.toUpperCase();
    const location = `${sheetName}!${address}`;
    usedCells.set(location, [...(usedCells.get(location) ?? []), fieldKey]);

    const sheet = sheets.find((s) => s.name === sheetName);
    if (!sheet) {
      errors.push(`존재하지 않는 시트입니다: ${sheetName} (${fieldKey})`);
      continue;
    }

    const position = parseAddress(address);
    if (position.row > sheet.rows || position.col > sheet.cols) {
      errors.push(`존재하지 않는 셀입니다: ${location} (${fieldKey}), 시트의 사용 범위를 벗어났습니다.`);
      continue;
    }

    const merge = sheet.merges.find((range) => {
      const [start, end] = range.split(':').map(parseAddress);
      return position.row >= start.row && position.row <= end.row && position.col >= start.col && position.col <= end.col;
    });
    if (merge && merge.split(':')[0] !== address) {
      errors.push(`존재하지 않는 셀입니다: ${location} (${fieldKey}), 병합 영역 ${merge}의 첫 칸에 매칭해야 합니다.`);
      continue;
    }

    if (sheet.cells.some((c) => c.address === address && c.isFormula)) {
      errors.push(`수식 셀에는 매칭할 수 없습니다: ${location} (${fieldKey})`);
    }
  }

  for (const [location, keys] of usedCells) {
    if (keys.length > 1) errors.push(`한 셀에 중복 매칭되었습니다: ${location} (${keys.join(', ')})`);
  }

  return errors;
}
