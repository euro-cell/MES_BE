import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogFilling } from '../../../../common/entities/worklog/worklog-12-filling.entity';
import { CreateFillingWorklogDto, FillingWorklogListResponseDto, UpdateFillingWorklogDto } from '../../../../common/dtos/worklog/12-filling.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

@Injectable()
export class FillingService {
  constructor(
    @InjectRepository(WorklogFilling)
    private readonly worklogFillingRepository: Repository<WorklogFilling>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createFillingWorklog(projectId: number, dto: CreateFillingWorklogDto): Promise<WorklogFilling> {
    const worklog = this.worklogFillingRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return this.worklogFillingRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<FillingWorklogListResponseDto[]> {
    const worklogs = await this.worklogFillingRepository.find({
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
    const worklog = await this.worklogFillingRepository.findOne({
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

  async updateFillingWorklog(worklogId: string, updateFillingWorklogDto: UpdateFillingWorklogDto): Promise<WorklogFilling> {
    const worklog = await this.worklogFillingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    Object.assign(worklog, updateFillingWorklogDto);
    return this.worklogFillingRepository.save(worklog);
  }

  async deleteFillingWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogFillingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    await this.worklogFillingRepository.remove(worklog);
  }
}
