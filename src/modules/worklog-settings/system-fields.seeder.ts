import { Repository } from 'typeorm';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { getSystemFields } from './system-fields.constant';

/** 공정에 없는 시스템 필드만 추가한다. 이미 있는 필드의 label 등은 덮어쓰지 않는다. */
export async function ensureSystemFields(fieldRepo: Repository<WorklogField>, processCode: string): Promise<void> {
  const existing = await fieldRepo.find({ where: { processCode } });
  const existingKeys = new Set(existing.map((f) => f.key));

  const missing = getSystemFields(processCode)
    .map((definition, index) => ({ ...definition, processCode, displayOrder: index + 1, isSystem: true }))
    .filter((f) => !existingKeys.has(f.key));

  if (missing.length > 0) await fieldRepo.save(fieldRepo.create(missing));
}
