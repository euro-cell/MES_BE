import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogCoating } from '../../../../common/entities/worklog/worklog-03-coating.entity';
import { CreateCoatingWorklogDto, CoatingWorklogListResponseDto, UpdateCoatingWorklogDto } from '../../../../common/dtos/worklog/03-coating.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

function getElectrodeType(lot: string | null | undefined): '양극' | '음극' | null {
  if (!lot || lot.length < 5) return null;
  const ch = lot[4].toUpperCase();
  if (ch === 'C') return '양극';
  if (ch === 'A') return '음극';
  return null;
}

@Injectable()
export class CoatingService {
  constructor(
    @InjectRepository(WorklogCoating)
    private readonly worklogCoatingRepository: Repository<WorklogCoating>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createCoatingWorklog(projectId: number, dto: CreateCoatingWorklogDto): Promise<WorklogCoating> {
    const worklog = this.worklogCoatingRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return this.worklogCoatingRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<CoatingWorklogListResponseDto[]> {
    const worklogs = await this.worklogCoatingRepository.find({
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
        electrodeType: getElectrodeType(worklog.coatingLot1),
      };
    });
    return worklogsWithRound.reverse();
  }

  async findWorklogById(worklogId: string) {
    const worklog = await this.worklogCoatingRepository.findOne({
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

  async updateCoatingWorklog(worklogId: string, updateCoatingWorklogDto: UpdateCoatingWorklogDto): Promise<WorklogCoating> {
    const worklog = await this.worklogCoatingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    Object.assign(worklog, updateCoatingWorklogDto);
    return this.worklogCoatingRepository.save(worklog);
  }

  async deleteCoatingWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogCoatingRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }

    await this.worklogCoatingRepository.remove(worklog);
  }
}
