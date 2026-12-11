import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan } from 'typeorm';
import { LotMixing } from '../../../../common/entities/lot/lot-01-mixing.entity';
import { LotSync } from '../../../../common/entities/lot/lot-sync.entity';
import { WorklogBinder } from '../../../../common/entities/worklog/worklog-01-binder.entity';
import { WorklogSlurry } from '../../../../common/entities/worklog/worklog-02-slurry.entity';

@Injectable()
export class MixingService {
  constructor(
    @InjectRepository(LotMixing)
    private readonly lotMixingRepo: Repository<LotMixing>,
    @InjectRepository(LotSync)
    private readonly lotSyncRepo: Repository<LotSync>,
    @InjectRepository(WorklogBinder)
    private readonly worklogBinderRepo: Repository<WorklogBinder>,
    @InjectRepository(WorklogSlurry)
    private readonly worklogSlurryRepo: Repository<WorklogSlurry>,
  ) {}

  async sync(projectId: number) {
    const lastSync = await this.getLastSync(projectId);

    const slurryWorklogs = await this.worklogSlurryRepo.find({
      where: lastSync ? { project: { id: projectId }, createdAt: MoreThan(lastSync.syncedAt) } : { project: { id: projectId } },
    });

    for (const slurry of slurryWorklogs) {
      if (!slurry.lot) continue;

      const exists = await this.lotMixingRepo.findOne({
        where: { lot: slurry.lot, project: { id: projectId } },
      });

      if (!exists) {
        const binder = await this.worklogBinderRepo.findOne({
          where: { lot: slurry.lot, project: { id: projectId } },
        });

        const lotMixing = this.lotMixingRepo.create({
          lot: slurry.lot,
          project: { id: projectId },
          processDate: slurry.manufactureDate,
          worklogSlurry: slurry,
          worklogBinder: binder ?? undefined,
        });
        await this.lotMixingRepo.save(lotMixing);
      }
    }

    if (lastSync) {
      lastSync.syncedAt = new Date();
      await this.lotSyncRepo.save(lastSync);
    } else {
      await this.lotSyncRepo.save({
        project: { id: projectId },
        process: 'mixing',
        syncedAt: new Date(),
      });
    }
  }

  async getLastSync(projectId: number) {
    return this.lotSyncRepo.findOne({
      where: { project: { id: projectId }, process: 'mixing' },
      order: { syncedAt: 'DESC' },
    });
  }

  async getMixingLots(projectId: number) {
    const lots = await this.lotMixingRepo.find({
      where: { project: { id: projectId } },
      relations: { worklogBinder: true, worklogSlurry: true },
      order: { processDate: 'DESC' },
    });

    return lots.map((lot) => ({
      id: lot.id,
      lot: lot.lot,
      processDate: lot.processDate,
      binder: lot.worklogBinder
        ? {
            viscosity: Number(lot.worklogBinder.viscosity),
            solidContent1: Number(lot.worklogBinder.solidContent1),
            solidContent2: Number(lot.worklogBinder.solidContent2),
            solidContent3: Number(lot.worklogBinder.solidContent3),
          }
        : null,
      slurry: lot.worklogSlurry
        ? {
            tempHumi: lot.worklogSlurry.tempHumi,
            activeMaterialInput: Number(lot.worklogSlurry.material1ActualInput),
            viscosityAfterMixing: Number(lot.worklogSlurry.viscosityAfterMixing),
            viscosityAfterDefoaming: Number(lot.worklogSlurry.viscosityAfterDefoaming),
            viscosityAfterStabilization: Number(lot.worklogSlurry.viscosityAfterStabilization),
            solidContent1: Number(lot.worklogSlurry.solidContent1Percentage),
            solidContent2: Number(lot.worklogSlurry.solidContent2Percentage),
            solidContent3: Number(lot.worklogSlurry.solidContent3Percentage),
            grindGage: [
              lot.worklogSlurry.grindGageFineParticle1,
              lot.worklogSlurry.grindGageLine1,
              lot.worklogSlurry.grindGageNonCoating1,
            ].join('-'),
          }
        : null,
    }));
  }
}
