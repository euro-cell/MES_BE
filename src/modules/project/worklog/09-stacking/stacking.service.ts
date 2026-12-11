import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { WorklogStacking } from '../../../../common/entities/worklog/worklog-09-stacking.entity';
import {
  CreateStackingWorklogDto,
  StackingWorklogListResponseDto,
  UpdateStackingWorklogDto,
} from '../../../../common/dtos/worklog/09-stacking.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

@Injectable()
export class StackingService {
  constructor(
    @InjectRepository(WorklogStacking)
    private readonly worklogStackingRepository: Repository<WorklogStacking>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createStackingWorklog(projectId: number, dto: CreateStackingWorklogDto): Promise<WorklogStacking> {
    const worklog = this.worklogStackingRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return this.worklogStackingRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<StackingWorklogListResponseDto[]> {
    const worklogs = await this.worklogStackingRepository.find({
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
    const worklog = await this.worklogStackingRepository.findOne({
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

  async updateStackingWorklog(worklogId: string, updateStackingWorklogDto: UpdateStackingWorklogDto): Promise<WorklogStacking> {
    const worklog = await this.worklogStackingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    Object.assign(worklog, updateStackingWorklogDto);
    return this.worklogStackingRepository.save(worklog);
  }

  async deleteStackingWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogStackingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    try {
      await this.worklogStackingRepository.remove(worklog);
    } catch (error) {
      if (error instanceof QueryFailedError && (error as unknown as { code?: string }).code === '23503') {
        throw new ConflictException('이 작업일지는 이미 Lot 관리로 동기화되어 삭제할 수 없습니다. 연결된 Lot을 먼저 확인해주세요.');
      }
      throw error;
    }
  }
}
