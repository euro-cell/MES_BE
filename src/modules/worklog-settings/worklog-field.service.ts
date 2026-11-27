import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogProcess } from '../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../common/entities/worklog-template/worklog-field-group.entity';
import { CreateWorklogProcessDto, UpdateWorklogProcessDto } from '../../common/dtos/worklog-settings/worklog-process.dto';
import {
  CreateWorklogFieldDto,
  CreateWorklogFieldGroupDto,
  UpdateWorklogFieldDto,
  UpdateWorklogFieldGroupDto,
} from '../../common/dtos/worklog-settings/worklog-field.dto';
import { WorklogFieldType } from '../../common/enums/worklog.enum';
import { ensureSystemFields } from './system-fields.seeder';

const EDITABLE_FIELD_PROPS = ['label', 'type', 'unit', 'section', 'displayOrder', 'required', 'options', 'isHidden'] as const;

/** 공정, 필드, 반복 블록 관리 */
@Injectable()
export class WorklogFieldService {
  constructor(
    @InjectRepository(WorklogProcess)
    private readonly processRepo: Repository<WorklogProcess>,
    @InjectRepository(WorklogField)
    private readonly fieldRepo: Repository<WorklogField>,
    @InjectRepository(WorklogFieldGroup)
    private readonly groupRepo: Repository<WorklogFieldGroup>,
  ) {}

  findProcesses() {
    return this.processRepo.find({ order: { displayOrder: 'ASC', id: 'ASC' } });
  }

  async createProcess(dto: CreateWorklogProcessDto) {
    if (await this.processRepo.findOne({ where: { code: dto.code } })) {
      throw new ConflictException('이미 존재하는 공정 코드입니다.');
    }
    const displayOrder = dto.displayOrder ?? (await this.processRepo.count()) + 1;
    const process = await this.processRepo.save(this.processRepo.create({ code: dto.code, name: dto.name, displayOrder }));
    await ensureSystemFields(this.fieldRepo, process.code);
    return process;
  }

  async updateProcess(code: string, dto: UpdateWorklogProcessDto) {
    const process = await this.findProcess(code);
    if (dto.name !== undefined) process.name = dto.name;
    if (dto.displayOrder !== undefined) process.displayOrder = dto.displayOrder;
    return this.processRepo.save(process);
  }

  async findFields(processCode: string) {
    await this.findProcess(processCode);
    return this.fieldRepo.find({ where: { processCode }, order: { displayOrder: 'ASC', id: 'ASC' } });
  }

  async createField(processCode: string, dto: CreateWorklogFieldDto) {
    await this.findProcess(processCode);
    await this.assertKeyAvailable(processCode, dto.key);

    const groupKey = dto.groupKey || null;
    if (groupKey) await this.findGroup(processCode, groupKey);
    this.assertOptions(dto.type, dto.options);

    const displayOrder = dto.displayOrder ?? (await this.fieldRepo.count({ where: { processCode } })) + 1;
    return this.fieldRepo.save(
      this.fieldRepo.create({
        processCode,
        key: dto.key,
        label: dto.label,
        type: dto.type,
        unit: dto.unit ?? null,
        section: dto.section ?? null,
        displayOrder,
        required: dto.required ?? false,
        options: dto.options ?? null,
        isSystem: false,
        isHidden: dto.isHidden ?? false,
        groupKey,
      }),
    );
  }

  async updateField(processCode: string, key: string, dto: UpdateWorklogFieldDto) {
    const field = await this.fieldRepo.findOne({ where: { processCode, key } });
    if (!field) throw new NotFoundException('필드를 찾을 수 없습니다.');

    if (dto.key !== undefined && dto.key !== field.key) {
      throw new BadRequestException('필드 key는 변경할 수 없습니다.');
    }
    if (dto.groupKey !== undefined && (dto.groupKey || null) !== field.groupKey) {
      throw new BadRequestException('필드의 반복 블록은 변경할 수 없습니다.');
    }

    const changed = EDITABLE_FIELD_PROPS.filter((name) => dto[name] !== undefined);
    // 화면에서 전체 값을 다시 보내는 경우가 있어, 실제로 값이 바뀐 항목만 거부한다.
    if (field.isSystem && changed.some((name) => name !== 'label' && JSON.stringify(dto[name]) !== JSON.stringify(field[name]))) {
      throw new BadRequestException('시스템 필드는 이름(label)만 변경할 수 있습니다.');
    }

    Object.assign(field, Object.fromEntries(changed.map((name) => [name, dto[name]])));
    if (!field.isSystem) this.assertOptions(field.type, field.options);
    return this.fieldRepo.save(field);
  }

  async findGroups(processCode: string) {
    await this.findProcess(processCode);
    return this.groupRepo.find({ where: { processCode }, order: { displayOrder: 'ASC', id: 'ASC' } });
  }

  async createGroup(processCode: string, dto: CreateWorklogFieldGroupDto) {
    await this.findProcess(processCode);
    await this.assertKeyAvailable(processCode, dto.key);

    const displayOrder = dto.displayOrder ?? (await this.groupRepo.count({ where: { processCode } })) + 1;
    return this.groupRepo.save(
      this.groupRepo.create({ processCode, key: dto.key, label: dto.label, maxCount: dto.maxCount, displayOrder }),
    );
  }

  async updateGroup(processCode: string, key: string, dto: UpdateWorklogFieldGroupDto) {
    const group = await this.findGroup(processCode, key);
    if (dto.key !== undefined && dto.key !== group.key) {
      throw new BadRequestException('반복 블록 key는 변경할 수 없습니다.');
    }
    if (dto.label !== undefined) group.label = dto.label;
    if (dto.maxCount !== undefined) group.maxCount = dto.maxCount;
    if (dto.displayOrder !== undefined) group.displayOrder = dto.displayOrder;
    return this.groupRepo.save(group);
  }

  private async findProcess(code: string) {
    const process = await this.processRepo.findOne({ where: { code } });
    if (!process) throw new NotFoundException('공정을 찾을 수 없습니다.');
    return process;
  }

  private async findGroup(processCode: string, key: string) {
    const group = await this.groupRepo.findOne({ where: { processCode, key } });
    if (!group) throw new NotFoundException('반복 블록을 찾을 수 없습니다.');
    return group;
  }

  /** 필드 key와 반복 블록 key는 data(jsonb)의 같은 이름 공간을 쓰므로 서로 겹칠 수 없다. */
  private async assertKeyAvailable(processCode: string, key: string) {
    const field = await this.fieldRepo.findOne({ where: { processCode, key } });
    const group = await this.groupRepo.findOne({ where: { processCode, key } });
    if (field || group) throw new ConflictException('이미 사용 중인 key입니다.');
  }

  private assertOptions(type: WorklogFieldType, options?: string[] | null) {
    if (type === WorklogFieldType.SELECT && !options?.length) {
      throw new BadRequestException('select 타입은 선택 항목(options)이 필요합니다.');
    }
  }
}
