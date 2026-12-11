import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Equipment } from '../../../common/entities/equipment/equipment.entity';
import { Worklog } from '../../../common/entities/worklog-template/worklog.entity';
import { WorklogProcess } from '../../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../../common/entities/worklog-template/worklog-field.entity';
import { WorklogTemplateMapping } from '../../../common/entities/worklog-template/worklog-template-mapping.entity';
import { RustfsService } from '../../../common/services/rustfs.service';
import { WorklogFieldType } from '../../../common/enums/worklog.enum';
import { toRows } from './worklog-form.util';
import { toWorklogValues } from './worklog-record.util';
import { buildWorklogWorkbook, WorklogSheetInput } from './worklog-workbook.util';

/** YYMMDD */
const shortDate = (value: string) => value.slice(2, 10).replace(/-/g, '');

@Injectable()
export class WorklogExportService {
  constructor(
    @InjectRepository(Worklog)
    private readonly worklogRepo: Repository<Worklog>,
    @InjectRepository(WorklogProcess)
    private readonly processRepo: Repository<WorklogProcess>,
    @InjectRepository(WorklogField)
    private readonly fieldRepo: Repository<WorklogField>,
    @InjectRepository(WorklogTemplateMapping)
    private readonly mappingRepo: Repository<WorklogTemplateMapping>,
    @InjectRepository(Equipment)
    private readonly equipmentRepo: Repository<Equipment>,
    private readonly rustfsService: RustfsService,
  ) {}

  async export(worklogIds: number[]): Promise<{ buffer: Buffer; filename: string }> {
    const worklogs = await this.worklogRepo.find({
      where: { id: In(worklogIds) },
      relations: { project: true, template: true },
      order: { manufactureDate: 'ASC', id: 'ASC' },
    });
    if (worklogs.length !== worklogIds.length || worklogs.some((w) => !w.project)) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    const files = new Map<number, Buffer>();
    const inputs: WorklogSheetInput[] = [];
    for (const worklog of worklogs) {
      let buffer = files.get(worklog.templateId);
      if (!buffer) {
        buffer = await this.readFile(worklog.template.fileKey);
        files.set(worklog.templateId, buffer);
      }
      const fields = await this.fieldRepo.find({ where: { processCode: worklog.processCode } });
      const mappings = await this.mappingRepo.find({ where: { templateId: worklog.templateId } });
      const values = toWorklogValues(worklog);
      inputs.push({
        buffer,
        fields,
        mappings,
        values,
        equipmentNames: await this.findEquipmentNames(fields, values),
        sheetName: shortDate(String(worklog.manufactureDate)),
      });
    }

    return { buffer: await buildWorklogWorkbook(inputs), filename: await this.getFilename(worklogs) };
  }

  private async findEquipmentNames(fields: WorklogField[], values: Record<string, unknown>) {
    const ids = fields
      .filter((f) => f.type === WorklogFieldType.EQUIPMENT)
      .flatMap((f) => (f.groupKey ? toRows(values[f.groupKey]).map((row) => row[f.key]) : [values[f.key]]))
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0);
    if (ids.length === 0) return new Map<number, string>();

    const equipments = await this.equipmentRepo.find({ where: { id: In(ids) }, withDeleted: true });
    return new Map(equipments.map((e) => [e.id, e.name]));
  }

  private async readFile(key: string) {
    const stream = await this.rustfsService.getStream(key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Uint8Array));
    return Buffer.concat(chunks);
  }

  /** {공정명}_작업일지_{프로젝트명}_{YYYYMMDD}.xlsx. 공정이나 프로젝트가 섞이면 해당 부분은 생략 */
  private async getFilename(worklogs: Worklog[]) {
    const processCodes = new Set(worklogs.map((w) => w.processCode));
    const projectNames = new Set(worklogs.map((w) => w.project.name));
    const process = processCodes.size === 1 ? await this.processRepo.findOne({ where: { code: worklogs[0].processCode } }) : null;

    const now = new Date();
    const date = [now.getFullYear() % 100, now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('');
    return `${[process?.name, '작업일지', projectNames.size === 1 ? worklogs[0].project.name : null, date].filter(Boolean).join('_')}.xlsx`;
  }
}
