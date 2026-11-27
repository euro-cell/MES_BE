import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WorklogProcess } from '../../common/entities/worklog-template/worklog-process.entity';
import { WorklogFieldGroup } from '../../common/entities/worklog-template/worklog-field-group.entity';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogTemplate } from '../../common/entities/worklog-template/worklog-template.entity';
import { WorklogTemplateMapping } from '../../common/entities/worklog-template/worklog-template-mapping.entity';
import { Worklog } from '../../common/entities/worklog-template/worklog.entity';
import { WorklogSettingsController } from './worklog-settings.controller';
import { WorklogFieldService } from './worklog-field.service';
import { WorklogTemplateService } from './worklog-template.service';
import { WorklogMappingService } from './worklog-mapping.service';
import { WorklogSettingsSeedService } from './worklog-settings-seed.service';

@Module({
  imports: [TypeOrmModule.forFeature([WorklogProcess, WorklogFieldGroup, WorklogField, WorklogTemplate, WorklogTemplateMapping, Worklog])],
  controllers: [WorklogSettingsController],
  providers: [WorklogFieldService, WorklogTemplateService, WorklogMappingService, WorklogSettingsSeedService],
})
export class WorklogSettingsModule {}
