import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, FindOptionsWhere, In, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { Project } from '../../../common/entities/project/project.entity';
import { Equipment } from '../../../common/entities/equipment/equipment.entity';
import { Worklog } from '../../../common/entities/worklog-template/worklog.entity';
import { WorklogProcess } from '../../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../../common/entities/worklog-template/worklog-field-group.entity';
import { WorklogTemplate } from '../../../common/entities/worklog-template/worklog-template.entity';
import { WorklogTemplateMapping } from '../../../common/entities/worklog-template/worklog-template-mapping.entity';
import { CreateWorklogDto, UpdateWorklogDto, WorklogFormQueryDto, WorklogListQueryDto } from '../../../common/dtos/worklog-v2/worklog.dto';
import { WorklogTemplateStatus } from '../../../common/enums/worklog.enum';
import { buildFormSections, PROJECT_NO_KEY, WorklogValues } from './worklog-form.util';
import { REQUIRED_COLUMNS, validateValues } from './worklog-values.util';
import { applyWorklogValues, toWorklogValues } from './worklog-record.util';
import { getElectrodeType } from './worklog-electrode.util';

/** 원통형 공용 작업일지: 공정 조회, 폼 정의, CRUD */
@Injectable()
export class WorklogV2Service {
  constructor(
    @InjectRepository(Worklog)
    private readonly worklogRepo: Repository<Worklog>,
    @InjectRepository(Project)
    private readonly projectRepo: Repository<Project>,
    @InjectRepository(WorklogProcess)
    private readonly processRepo: Repository<WorklogProcess>,
    @InjectRepository(WorklogField)
    private readonly fieldRepo: Repository<WorklogField>,
    @InjectRepository(WorklogFieldGroup)
    private readonly groupRepo: Repository<WorklogFieldGroup>,
    @InjectRepository(WorklogTemplate)
    private readonly templateRepo: Repository<WorklogTemplate>,
    @InjectRepository(WorklogTemplateMapping)
    private readonly mappingRepo: Repository<WorklogTemplateMapping>,
    @InjectRepository(Equipment)
    private readonly equipmentRepo: Repository<Equipment>,
  ) {}

  /** 프로젝트 생산계획의 공정 템플릿 중 작업일지 공정. 한 항목에 연결된 공정은 공정 마스터 순서로 나열한다 */
  async getProjectProcesses(projectId: number) {
    const project = await this.findProject(projectId);
    const template = project.plan?.template;
    const items = [...(template?.items ?? [])].sort((a, b) => a.order - b.order);
    const linked = [...new Set(items.flatMap((item) => item.processCodes ?? []))];

    const processes = linked.length ? await this.processRepo.find({ where: { code: In(linked) }, order: { displayOrder: 'ASC' } }) : [];
    const codes = [...new Set(items.flatMap((item) => processes.filter((p) => item.processCodes?.includes(p.code)).map((p) => p.code)))];
    const activeTemplates = codes.length
      ? await this.templateRepo.find({ where: { processCode: In(codes), status: WorklogTemplateStatus.ACTIVE } })
      : [];

    return {
      projectId,
      projectName: project.name,
      formFactor: template?.formFactor ?? null,
      processes: codes.map((code) => {
        const own = items.filter((item) => item.processCodes?.includes(code));
        return {
          code,
          name: processes.find((p) => p.code === code)!.name,
          // 공정이 여러 항목에 연결되면 가장 앞 항목의 순서를 쓴다.
          order: own[0].order,
          types: [...new Set(own.flatMap((item) => item.types ?? []))],
          hasActiveTemplate: activeTemplates.some((t) => t.processCode === code),
        };
      }),
      // 작업일지 공정을 선택하지 않은 항목. FE가 기존 작업일지 화면과 연결한다.
      unlinkedItems: items.filter((item) => !item.processCodes?.length).map(({ group, name, order }) => ({ group, name, order })),
    };
  }

  async getForm(query: WorklogFormQueryDto) {
    if (query.worklogId) {
      const worklog = await this.findWorklog(query.worklogId);
      const template = await this.findTemplate(worklog.templateId);
      return this.buildForm(worklog.project, template, toWorklogValues(worklog));
    }

    if (!query.projectId || !query.processCode) {
      throw new BadRequestException('projectId와 processCode 또는 worklogId가 필요합니다.');
    }
    const project = await this.findProject(query.projectId);
    this.assertProjectProcess(project, query.processCode);
    return this.buildForm(project, await this.findActiveTemplate(query.processCode));
  }

  async findAll({ projectId, processCode, from, to }: WorklogListQueryDto) {
    const where: FindOptionsWhere<Worklog> = { project: { id: projectId } };
    if (processCode) where.processCode = processCode;
    // 컬럼 타입은 date라 문자열(YYYY-MM-DD)로 비교한다.
    const start = from?.slice(0, 10) as unknown as Date | undefined;
    const end = to?.slice(0, 10) as unknown as Date | undefined;
    if (start && end) where.manufactureDate = Between(start, end);
    else if (start) where.manufactureDate = MoreThanOrEqual(start);
    else if (end) where.manufactureDate = LessThanOrEqual(end);

    const worklogs = await this.worklogRepo.find({
      where,
      relations: { template: true },
      order: { manufactureDate: 'DESC', id: 'DESC' },
    });
    return worklogs.map((w) => ({
      id: w.id,
      processCode: w.processCode,
      manufactureDate: w.manufactureDate,
      productionLot: w.productionLot,
      electrodeType: getElectrodeType(w),
      worker: w.worker,
      writer: w.writer,
      line: w.line,
      shift: w.shift,
      templateId: w.templateId,
      version: w.template.version,
      createdBy: w.createdBy,
      updatedAt: w.updatedAt,
    }));
  }

  async findOne(id: number) {
    const worklog = await this.findWorklog(id);
    return {
      id: worklog.id,
      projectId: worklog.project.id,
      projectName: worklog.project.name,
      processCode: worklog.processCode,
      templateId: worklog.templateId,
      version: worklog.template.version,
      createdBy: worklog.createdBy,
      updatedBy: worklog.updatedBy,
      createdAt: worklog.createdAt,
      updatedAt: worklog.updatedAt,
      values: toWorklogValues(worklog),
    };
  }

  async create(dto: CreateWorklogDto, userName: string | null) {
    const project = await this.findProject(dto.projectId);
    this.assertProjectProcess(project, dto.processCode);
    // templateId는 클라이언트 값을 받지 않고 active 버전으로 고정한다.
    const template = await this.findActiveTemplate(dto.processCode);

    const worklog = this.worklogRepo.create({
      project,
      processCode: dto.processCode,
      templateId: template.id,
      createdBy: userName as string,
      updatedBy: userName as string,
    });
    await this.fillValues(worklog, project, template, dto.values);
    const saved = await this.worklogRepo.save(worklog);
    return this.findOne(saved.id);
  }

  async update(id: number, dto: UpdateWorklogDto, userName: string | null) {
    const worklog = await this.findWorklog(id);
    const template = await this.findTemplate(worklog.templateId);
    await this.fillValues(worklog, worklog.project, template, dto.values, toWorklogValues(worklog));
    worklog.updatedBy = userName as string;
    // 로드된 설비 관계가 있으면 save가 plant 컬럼을 이전 값으로 되돌린다.
    delete (worklog as Partial<Worklog>).plantEquipment;
    await this.worklogRepo.save(worklog);
    return this.findOne(id);
  }

  async remove(id: number) {
    await this.findWorklog(id);
    await this.worklogRepo.softDelete(id);
    return { message: '작업일지를 삭제했습니다.' };
  }

  private async buildForm(project: Project, template: WorklogTemplate, existing?: WorklogValues) {
    const { processCode } = template;
    const [fields, groups, mappings] = await Promise.all([
      this.fieldRepo.find({ where: { processCode } }),
      this.groupRepo.find({ where: { processCode } }),
      this.mappingRepo.find({ where: { templateId: template.id } }),
    ]);
    return {
      templateId: template.id,
      version: template.version,
      processCode,
      projectId: project.id,
      projectName: project.name,
      sections: buildFormSections(fields, groups, mappings, existing),
    };
  }

  private async fillValues(worklog: Worklog, project: Project, template: WorklogTemplate, input: WorklogValues, existing?: WorklogValues) {
    const { sections } = await this.buildForm(project, template, existing);
    const { values, errors, equipmentIds } = validateValues(sections, input, existing);
    const formKeys = sections.flatMap((s) => s.fields).map((f) => f.key);

    // not null 컬럼은 양식에 매칭이 빠져 있어도 저장할 수 없다.
    for (const key of REQUIRED_COLUMNS) {
      if (!formKeys.includes(key) && !existing?.[key]) errors.push(`양식에 필수 항목이 매칭되어 있지 않습니다: ${key}`);
    }

    const ids = [...new Set(equipmentIds)];
    if (ids.length > 0 && (await this.equipmentRepo.count({ where: { id: In(ids) }, withDeleted: true })) !== ids.length) {
      errors.push('존재하지 않는 설비가 선택되었습니다.');
    }

    if (errors.length > 0) {
      throw new BadRequestException({ statusCode: 400, message: errors.join('\n'), errors });
    }
    applyWorklogValues(
      worklog,
      formKeys.filter((key) => key !== PROJECT_NO_KEY),
      values,
    );
  }

  private async findProject(id: number) {
    const project = await this.projectRepo.findOne({ where: { id }, relations: { plan: { template: { items: true } } } });
    if (!project) throw new NotFoundException('프로젝트를 찾을 수 없습니다.');
    return project;
  }

  private assertProjectProcess(project: Project, processCode: string) {
    if (!project.plan?.template?.items?.some((item) => item.processCodes?.includes(processCode))) {
      throw new BadRequestException('이 프로젝트의 공정 템플릿에 없는 공정입니다.');
    }
  }

  private async findWorklog(id: number) {
    const worklog = await this.worklogRepo.findOne({ where: { id }, relations: { project: true, template: true } });
    if (!worklog?.project) throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    return worklog;
  }

  private async findTemplate(id: number) {
    const template = await this.templateRepo.findOne({ where: { id } });
    if (!template) throw new NotFoundException('양식 버전을 찾을 수 없습니다.');
    return template;
  }

  private async findActiveTemplate(processCode: string) {
    const template = await this.templateRepo.findOne({ where: { processCode, status: WorklogTemplateStatus.ACTIVE } });
    if (!template) throw new NotFoundException('활성화된 작업일지 양식이 없습니다.');
    return template;
  }
}
