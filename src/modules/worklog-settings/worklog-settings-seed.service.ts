import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogProcess } from '../../common/entities/worklog-template/worklog-process.entity';
import { WorklogField } from '../../common/entities/worklog-template/worklog-field.entity';
import { WorklogFieldGroup } from '../../common/entities/worklog-template/worklog-field-group.entity';
import { DEFAULT_WORKLOG_PROCESSES } from './system-fields.constant';
import { ensureDefaultFields } from './default-fields.seeder';
import { ensureSystemFields } from './system-fields.seeder';

@Injectable()
export class WorklogSettingsSeedService implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(WorklogProcess)
    private readonly processRepo: Repository<WorklogProcess>,
    @InjectRepository(WorklogField)
    private readonly fieldRepo: Repository<WorklogField>,
    @InjectRepository(WorklogFieldGroup)
    private readonly groupRepo: Repository<WorklogFieldGroup>,
  ) {}

  async onApplicationBootstrap() {
    for (const { legacyName, ...process } of DEFAULT_WORKLOG_PROCESSES) {
      const exists = await this.processRepo.findOne({ where: { code: process.code } });
      if (!exists) {
        await this.processRepo.save(this.processRepo.create(process));
      } else if (exists.name === legacyName) {
        // 예전 한글 기본 이름 그대로인 경우만 바꾸고, 직접 바꾼 이름은 건드리지 않는다.
        await this.processRepo.update({ code: process.code }, { name: process.name });
      }
    }

    // 설정 API로 추가한 공정에도 이후 늘어난 시스템 필드를 채운다.
    for (const { code } of await this.processRepo.find()) {
      await ensureSystemFields(this.fieldRepo, code);
      await ensureDefaultFields(this.fieldRepo, this.groupRepo, code);
    }
  }
}
