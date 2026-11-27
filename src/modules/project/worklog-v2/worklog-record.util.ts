import { Worklog } from '../../../common/entities/worklog-template/worklog.entity';
import { PROJECT_NO_KEY, WorklogValues } from './worklog-form.util';
import { COLUMN_MAX_LENGTH } from './worklog-values.util';

const COLUMN_KEYS = Object.keys(COLUMN_MAX_LENGTH);

/** 컬럼과 data(jsonb), 프로젝트 이름을 하나의 값 객체로 합친다. project 관계가 필요하다. */
export function toWorklogValues(worklog: Worklog): WorklogValues {
  const columns = worklog as unknown as Record<string, unknown>;
  const values: WorklogValues = { ...worklog.data };
  for (const key of COLUMN_KEYS) {
    if (columns[key] !== null && columns[key] !== undefined) values[key] = columns[key];
  }
  values[PROJECT_NO_KEY] = worklog.project?.name;
  return values;
}

/**
 * 검증된 값을 엔티티에 반영한다.
 * 폼에 없는 컬럼은 그대로 두고, data는 전체 교체한다.
 */
export function applyWorklogValues(worklog: Worklog, formKeys: string[], values: WorklogValues): void {
  const columns = worklog as unknown as Record<string, unknown>;
  const data: WorklogValues = { ...values };
  for (const key of COLUMN_KEYS) {
    if (formKeys.includes(key)) columns[key] = values[key] ?? null;
    delete data[key];
  }
  delete data[PROJECT_NO_KEY];
  worklog.data = data;
}
