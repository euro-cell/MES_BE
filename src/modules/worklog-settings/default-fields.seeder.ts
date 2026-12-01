import { Repository } from 'typeorm';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../common/entities/worklog-template/worklog-field-group.entity';
import { DEFAULT_PROCESS_FIELDS } from './default-fields.constant';

/**
 * 공정에 없는 기본 반복 블록과 필드만 추가한다. 이미 있는 것은 덮어쓰지 않는다.
 * 블록과 필드는 key를 함께 쓰므로, 같은 key를 다른 쪽이 사용 중이면 추가하지 않는다.
 */
export async function ensureDefaultFields(
  fieldRepo: Repository<WorklogField>,
  groupRepo: Repository<WorklogFieldGroup>,
  processCode: string,
): Promise<void> {
  const defaults = DEFAULT_PROCESS_FIELDS[processCode];
  if (!defaults) return;

  const fieldKeys = new Set((await fieldRepo.find({ where: { processCode } })).map((f) => f.key));
  const groupKeys = new Set((await groupRepo.find({ where: { processCode } })).map((g) => g.key));

  const groups = defaults.groups.filter((g) => !groupKeys.has(g.key) && !fieldKeys.has(g.key));
  if (groups.length > 0) await groupRepo.save(groupRepo.create(groups.map((g) => ({ ...g, processCode }))));
  for (const group of groups) groupKeys.add(group.key);

  const fields = defaults.fields.filter(
    (f) => !fieldKeys.has(f.key) && !groupKeys.has(f.key) && (!f.groupKey || groupKeys.has(f.groupKey)),
  );
  if (fields.length > 0) await fieldRepo.save(fieldRepo.create(fields.map((f) => ({ ...f, processCode }))));
}
