import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { extname } from 'path';
import { WorklogProcess } from '../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogTemplate } from '../../common/entities/worklog-template/worklog-template.entity';
import { WorklogTemplateMapping } from '../../common/entities/worklog-template/worklog-template-mapping.entity';
import { Worklog } from '../../common/entities/worklog-template/worklog.entity';
import { RustfsService } from '../../common/services/rustfs.service';
import { WorklogTemplateStatus } from '../../common/enums/worklog.enum';
import { PreviewSheet, readWorkbookSheets } from './worklog-sheet.util';
import { validateMappings } from './worklog-mapping.util';

/** 양식 버전 관리: 목록, 업로드, 미리보기, 활성화 */
@Injectable()
export class WorklogTemplateService {
  constructor(
    @InjectRepository(WorklogProcess)
    private readonly processRepo: Repository<WorklogProcess>,
    @InjectRepository(WorklogTemplate)
    private readonly templateRepo: Repository<WorklogTemplate>,
    @InjectRepository(Worklog)
    private readonly worklogRepo: Repository<Worklog>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly rustfsService: RustfsService,
  ) {}

  async findByProcess(processCode: string) {
    await this.assertProcess(processCode);
    const templates = await this.templateRepo.find({ where: { processCode }, order: { version: 'DESC' } });
    return Promise.all(
      templates.map(async (template) => ({
        ...template,
        worklogCount: await this.worklogRepo.count({ where: { templateId: template.id } }),
      })),
    );
  }

  async upload(processCode: string, file: Express.Multer.File | undefined, note: string | undefined, userName: string | null) {
    await this.assertProcess(processCode);
    if (!file) throw new BadRequestException('업로드할 파일이 없습니다.');
    if (extname(file.originalname).toLowerCase() !== '.xlsx') {
      throw new BadRequestException('xlsx 파일만 업로드할 수 있습니다.');
    }
    const sheets = await readWorkbookSheets(file.buffer).catch(() => null);
    if (!sheets?.length) throw new BadRequestException('엑셀 파일을 읽을 수 없습니다.');

    const { key, originalName } = await this.rustfsService.uploadFile(`worklog-templates/${processCode}`, file);

    try {
      return await this.dataSource.transaction(async (manager) => {
        // 같은 공정의 동시 업로드가 같은 버전 번호를 받지 않도록 공정 행을 잠근다.
        await manager.findOne(WorklogProcess, { where: { code: processCode }, lock: { mode: 'pessimistic_write' } });

        const latest = await manager.findOne(WorklogTemplate, { where: { processCode }, order: { version: 'DESC' } });
        const template = await manager.save(
          manager.create(WorklogTemplate, {
            processCode,
            version: (latest?.version ?? 0) + 1,
            fileKey: key,
            originalName,
            status: WorklogTemplateStatus.DRAFT,
            note: note || null,
            createdBy: userName,
          }),
        );
        await this.copyActiveMappings(manager, processCode, template.id);
        return template;
      });
    } catch (error) {
      await this.rustfsService.delete(key);
      throw error;
    }
  }

  async preview(id: number) {
    const template = await this.findOne(id);
    return { sheets: await this.loadSheets(template) };
  }

  async download(id: number) {
    const template = await this.findOne(id);
    return this.rustfsService.download(template.fileKey, template.originalName);
  }

  async activate(id: number) {
    const target = await this.findOne(id);
    this.assertDraft(target);
    const sheets = await this.loadSheets(target);

    return this.dataSource.transaction(async (manager) => {
      // 검증 중에 매칭이 바뀌지 않도록 버전 행을 잠근다.
      const template = await manager.findOne(WorklogTemplate, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!template) throw new NotFoundException('양식 버전을 찾을 수 없습니다.');
      this.assertDraft(template);

      const { processCode } = template;
      const mappings = await manager.find(WorklogTemplateMapping, { where: { templateId: id } });
      const systemFields = await manager.find(WorklogField, { where: { processCode, isSystem: true }, order: { displayOrder: 'ASC' } });
      const errors = validateMappings(mappings, systemFields, sheets);
      if (errors.length > 0) {
        throw new BadRequestException({ statusCode: 400, message: '양식을 활성화할 수 없습니다.', errors });
      }

      // 공정당 active는 하나(unique index)이므로 기존 버전을 먼저 내린다.
      await manager.update(
        WorklogTemplate,
        { processCode, status: WorklogTemplateStatus.ACTIVE },
        { status: WorklogTemplateStatus.RETIRED },
      );
      template.status = WorklogTemplateStatus.ACTIVE;
      template.activatedAt = new Date();
      return manager.save(template);
    });
  }

  private async findOne(id: number) {
    const template = await this.templateRepo.findOne({ where: { id } });
    if (!template) throw new NotFoundException('양식 버전을 찾을 수 없습니다.');
    return template;
  }

  private async copyActiveMappings(manager: EntityManager, processCode: string, templateId: number) {
    const active = await manager.findOne(WorklogTemplate, { where: { processCode, status: WorklogTemplateStatus.ACTIVE } });
    if (!active) return;

    const mappings = await manager.find(WorklogTemplateMapping, { where: { templateId: active.id } });
    if (mappings.length === 0) return;

    await manager.save(
      mappings.map(({ fieldKey, sheet, cell, repeatIndex }) =>
        manager.create(WorklogTemplateMapping, { templateId, fieldKey, sheet, cell, repeatIndex }),
      ),
    );
  }

  private async loadSheets(template: WorklogTemplate): Promise<PreviewSheet[]> {
    const stream = await this.rustfsService.getStream(template.fileKey);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    return readWorkbookSheets(Buffer.concat(chunks));
  }

  private assertDraft(template: WorklogTemplate) {
    if (template.status !== WorklogTemplateStatus.DRAFT) {
      throw new BadRequestException('작성 중(draft)인 버전만 활성화할 수 있습니다.');
    }
  }

  private async assertProcess(code: string) {
    if (!(await this.processRepo.findOne({ where: { code } }))) {
      throw new NotFoundException('공정을 찾을 수 없습니다.');
    }
  }
}
