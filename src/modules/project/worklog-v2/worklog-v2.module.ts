import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Project } from '../../../common/entities/project/project.entity';
import { Equipment } from '../../../common/entities/equipment/equipment.entity';
import { Worklog } from '../../../common/entities/worklog-template/worklog.entity';
import { WorklogProcess } from '../../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../../common/entities/worklog-template/worklog-field-group.entity';
import { WorklogTemplate } from '../../../common/entities/worklog-template/worklog-template.entity';
import { WorklogTemplateMapping } from '../../../common/entities/worklog-template/worklog-template-mapping.entity';
import { WorklogV2Controller } from './worklog-v2.controller';
import { WorklogV2Service } from './worklog-v2.service';
import { WorklogExportService } from './worklog-export.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Worklog,
      Project,
      Equipment,
      WorklogProcess,
      WorklogField,
      WorklogFieldGroup,
      WorklogTemplate,
      WorklogTemplateMapping,
    ]),
  ],
  controllers: [WorklogV2Controller],
  providers: [WorklogV2Service, WorklogExportService],
})
export class WorklogV2Module {}
