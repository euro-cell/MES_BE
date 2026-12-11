import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogFormation } from '../../../../common/entities/worklog/worklog-13-formation.entity';
import {
  CreateFormationWorklogDto,
  FormationWorklogListResponseDto,
  UpdateFormationWorklogDto,
} from '../../../../common/dtos/worklog/13-formation.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

@Injectable()
export class FormationService {
  constructor(
    @InjectRepository(WorklogFormation)
    private readonly worklogFormationRepository: Repository<WorklogFormation>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createFormationWorklog(projectId: number, dto: CreateFormationWorklogDto): Promise<WorklogFormation> {
    const worklog = this.worklogFormationRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return await this.worklogFormationRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<FormationWorklogListResponseDto[]> {
    const worklogs = await this.worklogFormationRepository.find({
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
    const worklog = await this.worklogFormationRepository.findOne({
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

  async updateFormationWorklog(worklogId: string, updateFormationWorklogDto: UpdateFormationWorklogDto): Promise<WorklogFormation> {
    const worklog = await this.worklogFormationRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }
    Object.assign(worklog, updateFormationWorklogDto);

    return await this.worklogFormationRepository.save(worklog);
  }

  async deleteFormationWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogFormationRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }
    await this.worklogFormationRepository.remove(worklog);
  }
}
