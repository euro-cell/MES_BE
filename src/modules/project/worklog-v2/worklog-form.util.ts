import { WorklogField } from '../../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../../common/entities/worklog-template/worklog-field-group.entity';
import { WorklogTemplateMapping } from '../../../common/entities/worklog-template/worklog-template-mapping.entity';
import { WorklogFieldType } from '../../../common/enums/worklog.enum';

/** 저장하지 않고 프로젝트 이름을 사용하는 시스템 필드 */
export const PROJECT_NO_KEY = 'projectNo';

export type WorklogValues = Record<string, unknown>;

export interface FormField {
  key: string;
  label: string;
  type: WorklogFieldType;
  unit: string | null;
  required: boolean;
  options: string[] | null;
  isSystem: boolean;
  readonly: boolean;
}

export interface FormGroupField extends FormField {
  /** 이 버전에서 칸이 매칭된 repeatIndex */
  repeatIndexes: number[];
}

export interface FormGroup {
  key: string;
  label: string;
  /** 이 버전에서 입력할 수 있는 최대 행 수 (매칭된 칸 기준) */
  maxCount: number;
  fields: FormGroupField[];
}

export interface FormSection {
  name: string;
  fields: FormField[];
  groups: FormGroup[];
}

export const isEmptyValue = (value: unknown) => value === undefined || value === null || value === '';

export const toRows = (value: unknown): WorklogValues[] => (Array.isArray(value) ? (value as WorklogValues[]) : []);

type MappingRef = Pick<WorklogTemplateMapping, 'fieldKey' | 'repeatIndex'>;

/**
 * 템플릿 버전에 매칭된 필드로 폼을 만든다.
 * 숨김 필드는 기존 작업일지에 값이 있을 때만 읽기 전용으로 포함한다.
 */
export function buildFormSections(
  fields: WorklogField[],
  groups: WorklogFieldGroup[],
  mappings: MappingRef[],
  existing?: WorklogValues,
): FormSection[] {
  const sections: FormSection[] = [];
  const sorted = [...fields].sort((a, b) => a.displayOrder - b.displayOrder || a.id - b.id);

  for (const field of sorted) {
    const own = mappings.filter((m) => m.fieldKey === field.key);
    if (own.length === 0) continue;

    if (field.isHidden) {
      const hasValue = field.groupKey
        ? toRows(existing?.[field.groupKey]).some((row) => !isEmptyValue(row[field.key]))
        : !isEmptyValue(existing?.[field.key]);
      if (!hasValue) continue;
    }

    const formField: FormField = {
      key: field.key,
      label: field.label,
      type: field.type,
      unit: field.unit,
      required: field.required,
      options: field.options,
      isSystem: field.isSystem,
      readonly: field.isHidden || field.key === PROJECT_NO_KEY,
    };
    const sectionName = field.section || '기타';

    if (!field.groupKey) {
      findSection(sections, sectionName).fields.push(formField);
      continue;
    }

    const group = groups.find((g) => g.key === field.groupKey);
    if (!group) continue;

    const repeatIndexes = own.map((m) => m.repeatIndex ?? 0).sort((a, b) => a - b);
    let formGroup = sections.flatMap((s) => s.groups).find((g) => g.key === group.key);
    if (!formGroup) {
      // 반복 블록은 첫 필드의 섹션에 둔다.
      formGroup = { key: group.key, label: group.label, maxCount: 0, fields: [] };
      findSection(sections, sectionName).groups.push(formGroup);
    }
    formGroup.maxCount = Math.max(formGroup.maxCount, repeatIndexes[repeatIndexes.length - 1] + 1);
    formGroup.fields.push({ ...formField, repeatIndexes });
  }

  return sections;
}

function findSection(sections: FormSection[], name: string): FormSection {
  let section = sections.find((s) => s.name === name);
  if (!section) {
    section = { name, fields: [], groups: [] };
    sections.push(section);
  }
  return section;
}
