import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogForming } from '../../../../common/entities/worklog/worklog-08-forming.entity';
import { CreateFormingWorklogDto, FormingWorklogListResponseDto, UpdateFormingWorklogDto } from '../../../../common/dtos/worklog/08-forming.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

@Injectable()
export class FormingService {
  constructor(
    @InjectRepository(WorklogForming)
    private readonly worklogFormingRepository: Repository<WorklogForming>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createFormingWorklog(projectId: number, dto: CreateFormingWorklogDto): Promise<WorklogForming> {
    const worklog = this.worklogFormingRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return this.worklogFormingRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<FormingWorklogListResponseDto[]> {
    const worklogs = await this.worklogFormingRepository.find({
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
    const worklog = await this.worklogFormingRepository.findOne({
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

  async updateFormingWorklog(worklogId: string, updateFormingWorklogDto: UpdateFormingWorklogDto): Promise<WorklogForming> {
    const worklog = await this.worklogFormingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    Object.assign(worklog, updateFormingWorklogDto);
    return this.worklogFormingRepository.save(worklog);
  }

  async deleteFormingWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogFormingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    await this.worklogFormingRepository.remove(worklog);
  }
}
