import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogWelding } from '../../../../common/entities/worklog/worklog-10-welding.entity';
import { CreateWeldingWorklogDto, WeldingWorklogListResponseDto, UpdateWeldingWorklogDto } from '../../../../common/dtos/worklog/10-welding.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

@Injectable()
export class WeldingService {
  constructor(
    @InjectRepository(WorklogWelding)
    private readonly worklogWeldingRepository: Repository<WorklogWelding>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createWeldingWorklog(projectId: number, dto: CreateWeldingWorklogDto): Promise<WorklogWelding> {
    const worklog = this.worklogWeldingRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return this.worklogWeldingRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<WeldingWorklogListResponseDto[]> {
    const worklogs = await this.worklogWeldingRepository.find({
      where: { project: { id: projectId } },
      order: { manufactureDate: 'ASC', createdAt: 'ASC' },
    });
    const dateRoundMap = new Map<string, number>();

    const worklogsWithRound = worklogs.map((worklog) => {
      const dateKey = worklog.manufactureDate.toString();
      const currentRound = dateRoundMap.get(dateKey) || 0;
      const round = currentRound + 1;
      dateRoundMap.set(dateKey, round);

      return {
        id: worklog.id,
        workDate: worklog.manufactureDate.toString(),
        round: round,
        writer: worklog.writer || '',
      };
    });
    return worklogsWithRound.reverse();
  }

  async findWorklogById(worklogId: string) {
    const worklog = await this.worklogWeldingRepository.findOne({
      where: { id: +worklogId },
      relations: { project: true },
    });

    if (!worklog) {
      return null;
    }

    // plant ID를 plant name으로 변환
    let plantName: string | null = null;
    if (worklog.plant) {
      plantName = await this.equipmentService.findNameById(worklog.plant);
    }

    const { project, plant, ...rest } = worklog;
    return {
      ...rest,
      projectId: project?.name || '',
      plant: plantName,
    };
  }

  async updateWeldingWorklog(worklogId: string, updateWeldingWorklogDto: UpdateWeldingWorklogDto): Promise<WorklogWelding> {
    const worklog = await this.worklogWeldingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    Object.assign(worklog, updateWeldingWorklogDto);
    return this.worklogWeldingRepository.save(worklog);
  }

  async deleteWeldingWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogWeldingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    await this.worklogWeldingRepository.remove(worklog);
  }
}
