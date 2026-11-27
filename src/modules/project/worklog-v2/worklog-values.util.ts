import { WorklogFieldType } from '../../../common/enums/worklog.enum';
import { FormField, FormGroup, FormSection, isEmptyValue, toRows, WorklogValues } from './worklog-form.util';

/** worklogs 테이블의 컬럼에 저장하는 key와 최대 길이 (null은 제한 없음 또는 문자열이 아님) */
export const COLUMN_MAX_LENGTH: Record<string, number | null> = {
  manufactureDate: null,
  worker: 50,
  line: 50,
  plant: null,
  shift: 20,
  equipmentCheckResult: 50,
  jigNumber: 50,
  equipmentIssue: 50,
  tempHumi: 50,
  cleanCheck: 50,
  safety: 50,
  remark: null,
  writer: 50,
  reviewer: 50,
  approver: 50,
  productionLot: 100,
};

/** DB에서 not null인 컬럼 */
export const REQUIRED_COLUMNS = ['manufactureDate', 'worker', 'line', 'shift', 'productionLot'];

export interface ValidationResult {
  values: WorklogValues;
  errors: string[];
  /** 존재 확인이 필요한 설비 ID */
  equipmentIds: number[];
}

type Converted = { value: unknown } | { error: string };

function convert(field: FormField, raw: unknown): Converted {
  switch (field.type) {
    case WorklogFieldType.NUMBER: {
      const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
      return typeof value === 'number' && Number.isFinite(value) ? { value } : { error: '숫자를 입력해주세요.' };
    }
    case WorklogFieldType.DATE: {
      const valid =
        typeof raw === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(raw) &&
        !Number.isNaN(Date.parse(raw)) &&
        new Date(raw).toISOString().startsWith(raw);
      return valid ? { value: raw } : { error: '날짜 형식(YYYY-MM-DD)이 올바르지 않습니다.' };
    }
    case WorklogFieldType.TIME:
      return typeof raw === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(raw)
        ? { value: raw }
        : { error: '시간 형식(HH:mm)이 올바르지 않습니다.' };
    case WorklogFieldType.CHECK:
      return typeof raw === 'boolean' ? { value: raw } : { error: '체크 값은 true 또는 false여야 합니다.' };
    case WorklogFieldType.SELECT:
      return typeof raw === 'string' && field.options?.includes(raw) ? { value: raw } : { error: '선택 항목에 없는 값입니다.' };
    case WorklogFieldType.EQUIPMENT:
      return Number.isInteger(raw) && (raw as number) > 0 ? { value: raw } : { error: '설비를 선택해주세요.' };
    default:
      return typeof raw === 'string' ? { value: raw } : { error: '문자열을 입력해주세요.' };
  }
}

/**
 * 폼 정의로 타입과 필수 여부를 검사하고 저장할 값을 만든다.
 * 읽기 전용 필드는 보낸 값을 무시하고 기존 값을 유지한다.
 */
export function validateValues(sections: FormSection[], input: WorklogValues, existing: WorklogValues = {}): ValidationResult {
  const result: ValidationResult = { values: {}, errors: [], equipmentIds: [] };
  const fields = sections.flatMap((s) => s.fields);
  const groups = sections.flatMap((s) => s.groups);

  const known = new Set([...fields.map((f) => f.key), ...groups.map((g) => g.key)]);
  for (const key of Object.keys(input)) {
    if (!known.has(key)) result.errors.push(`이 양식에 없는 항목입니다: ${key}`);
  }

  for (const field of fields) {
    if (field.readonly) {
      if (!isEmptyValue(existing[field.key])) result.values[field.key] = existing[field.key];
      continue;
    }
    readValue(field, input[field.key], field.label, field.required, result, result.values);
  }

  for (const group of groups) validateGroup(group, input[group.key], toRows(existing[group.key]), result);

  return result;
}

function readValue(field: FormField, raw: unknown, name: string, required: boolean, result: ValidationResult, target: WorklogValues) {
  if (isEmptyValue(raw) || (typeof raw === 'string' && raw.trim() === '')) {
    if (required) result.errors.push(`${name}: 필수 입력 항목입니다.`);
    return;
  }

  const converted = convert(field, raw);
  if ('error' in converted) {
    result.errors.push(`${name}: ${converted.error}`);
    return;
  }

  const maxLength = COLUMN_MAX_LENGTH[field.key];
  if (maxLength && String(converted.value).length > maxLength) {
    result.errors.push(`${name}: ${maxLength}자 이내로 입력해주세요.`);
    return;
  }

  if (field.type === WorklogFieldType.EQUIPMENT) result.equipmentIds.push(converted.value as number);
  target[field.key] = converted.value;
}

/** 행 위치가 엑셀 칸과 대응하므로 순서를 유지하고, 끝의 빈 행만 제거한다. */
function validateGroup(group: FormGroup, raw: unknown, existingRows: WorklogValues[], result: ValidationResult) {
  if (raw !== undefined && raw !== null && !Array.isArray(raw)) {
    result.errors.push(`${group.label}: 목록 형식이어야 합니다.`);
    return;
  }
  const inputRows = (raw ?? []) as unknown[];
  if (inputRows.length > group.maxCount) {
    result.errors.push(`${group.label}: 최대 ${group.maxCount}행까지 입력할 수 있습니다.`);
    return;
  }

  const length = Math.max(inputRows.length, existingRows.length);
  const rows: WorklogValues[] = [];
  for (let index = 0; index < length; index++) {
    const inputRow = inputRows[index] ?? {};
    const rowName = `${group.label} ${index + 1}행`;
    if (typeof inputRow !== 'object' || Array.isArray(inputRow)) {
      result.errors.push(`${rowName}: 형식이 올바르지 않습니다.`);
      rows.push({});
      continue;
    }

    const source = inputRow as WorklogValues;
    const unknown = Object.keys(source).filter((key) => !group.fields.some((f) => f.key === key));
    if (unknown.length > 0) result.errors.push(`${rowName}: 이 양식에 없는 항목입니다: ${unknown.join(', ')}`);

    // 값이 하나도 없는 행은 필수 검사를 하지 않는다.
    const filled = group.fields.some((f) => !f.readonly && !isEmptyValue(source[f.key]));
    const row: WorklogValues = {};
    for (const field of group.fields) {
      if (field.readonly) {
        const kept = existingRows[index]?.[field.key];
        if (!isEmptyValue(kept)) row[field.key] = kept;
        continue;
      }
      const required = filled && field.required && field.repeatIndexes.includes(index);
      readValue(field, source[field.key], `${rowName} ${field.label}`, required, result, row);
    }
    rows.push(row);
  }

  while (rows.length > 0 && Object.keys(rows[rows.length - 1]).length === 0) rows.pop();
  if (rows.length > 0) result.values[group.key] = rows;
}
