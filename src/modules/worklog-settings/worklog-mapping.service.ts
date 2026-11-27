import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../common/entities/worklog-template/worklog-field-group.entity';
import { WorklogTemplate } from '../../common/entities/worklog-template/worklog-template.entity';
import { WorklogTemplateMapping } from '../../common/entities/worklog-template/worklog-template-mapping.entity';
import { ExpandGroupMappingsDto, SaveWorklogMappingsDto } from '../../common/dtos/worklog-settings/worklog-template.dto';
import { WorklogTemplateStatus } from '../../common/enums/worklog.enum';
import { expandGroupMappings, MappingInput } from './worklog-mapping.util';

@Injectable()
export class WorklogMappingService {
  constructor(
    @InjectRepository(WorklogTemplate)
    private readonly templateRepo: Repository<WorklogTemplate>,
    @InjectRepository(WorklogTemplateMapping)
    private readonly mappingRepo: Repository<WorklogTemplateMapping>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  async findByTemplate(templateId: number) {
    if (!(await this.templateRepo.findOne({ where: { id: templateId } }))) {
      throw new NotFoundException('양식 버전을 찾을 수 없습니다.');
    }
    return this.mappingRepo.find({ where: { templateId }, order: { id: 'ASC' } });
  }

  /** 전체 교체 */
  async replace(templateId: number, dto: SaveWorklogMappingsDto) {
    await this.dataSource.transaction(async (manager) => {
      const { processCode } = await this.lockDraft(manager, templateId);
      const fields = await manager.find(WorklogField, { where: { processCode } });
      const groups = await manager.find(WorklogFieldGroup, { where: { processCode } });

      for (const mapping of dto.mappings) {
        const field = fields.find((f) => f.key === mapping.fieldKey);
        if (!field) throw new BadRequestException(`존재하지 않는 필드입니다: ${mapping.fieldKey}`);

        const repeatIndex = mapping.repeatIndex ?? null;
        if (!field.groupKey) {
          if (repeatIndex !== null) {
            throw new BadRequestException(`반복 블록이 아닌 필드에는 repeatIndex를 지정할 수 없습니다: ${field.key}`);
          }
          continue;
        }
        const group = groups.find((g) => g.key === field.groupKey);
        if (!group || repeatIndex === null || repeatIndex >= group.maxCount) {
          throw new BadRequestException(`반복 블록 필드의 repeatIndex가 올바르지 않습니다: ${field.key}`);
        }
      }

      await manager.delete(WorklogTemplateMapping, { templateId });
      await this.insert(manager, templateId, dto.mappings);
    });
    return this.findByTemplate(templateId);
  }

  /** 첫 블록 매칭을 반복 확장해 해당 반복 블록의 매칭만 교체 저장한다. */
  async expandGroup(templateId: number, dto: ExpandGroupMappingsDto) {
    await this.dataSource.transaction(async (manager) => {
      const { processCode } = await this.lockDraft(manager, templateId);

      const group = await manager.findOne(WorklogFieldGroup, { where: { processCode, key: dto.groupKey } });
      if (!group) throw new NotFoundException('반복 블록을 찾을 수 없습니다.');
      if (dto.repeatCount > group.maxCount) {
        throw new BadRequestException(`반복 횟수는 최대 ${group.maxCount}회입니다.`);
      }

      const fields = await manager.find(WorklogField, { where: { processCode, groupKey: group.key } });
      const groupFieldKeys = fields.map((f) => f.key);
      const invalid = dto.mappings.find((m) => !groupFieldKeys.includes(m.fieldKey));
      if (invalid) throw new BadRequestException(`반복 블록에 속하지 않는 필드입니다: ${invalid.fieldKey}`);

      await manager.delete(WorklogTemplateMapping, { templateId, fieldKey: In(groupFieldKeys) });
      await this.insert(manager, templateId, expandGroupMappings(dto.mappings, dto.repeatCount, dto.rowOffset));
    });
    return this.findByTemplate(templateId);
  }

  private async lockDraft(manager: EntityManager, templateId: number) {
    const template = await manager.findOne(WorklogTemplate, { where: { id: templateId }, lock: { mode: 'pessimistic_write' } });
    if (!template) throw new NotFoundException('양식 버전을 찾을 수 없습니다.');
    if (template.status !== WorklogTemplateStatus.DRAFT) {
      throw new BadRequestException('작성 중(draft)인 버전만 매칭을 수정할 수 있습니다.');
    }
    return template;
  }

  private async insert(manager: EntityManager, templateId: number, mappings: MappingInput[]) {
    if (mappings.length === 0) return;
    await manager.save(
      mappings.map(({ fieldKey, sheet, cell, repeatIndex }) =>
        manager.create(WorklogTemplateMapping, {
          templateId,
          fieldKey,
          sheet,
          cell: cell.toUpperCase(),
          repeatIndex: repeatIndex ?? null,
        }),
      ),
    );
  }
}
