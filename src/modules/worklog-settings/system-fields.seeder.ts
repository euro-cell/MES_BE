import { Repository } from 'typeorm';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { getSystemFields } from './system-fields.constant';

/**
 * 공정에 없는 시스템 필드를 추가하고, 정의에서 빠진 시스템 필드는 삭제한다.
 * 이미 있는 필드의 label 등은 덮어쓰지 않는다.
 */
export async function ensureSystemFields(fieldRepo: Repository<WorklogField>, processCode: string): Promise<void> {
  const existing = await fieldRepo.find({ where: { processCode } });
  const existingKeys = new Set(existing.map((f) => f.key));

  const definitions = getSystemFields(processCode);

  const obsolete = existing.filter((f) => f.isSystem && !definitions.some((d) => d.key === f.key));
  if (obsolete.length > 0) await fieldRepo.remove(obsolete);

  const missing = definitions
    .map((definition, index) => ({ ...definition, processCode, displayOrder: index + 1, isSystem: true }))
    .filter((f) => !existingKeys.has(f.key));

  if (missing.length > 0) await fieldRepo.save(fieldRepo.create(missing));
}
