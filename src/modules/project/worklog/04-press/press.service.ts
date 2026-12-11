import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WorklogPress } from '../../../../common/entities/worklog/worklog-04-press.entity';
import { CreatePressWorklogDto, PressWorklogListResponseDto, UpdatePressWorklogDto } from '../../../../common/dtos/worklog/04-press.dto';
import { EquipmentService } from '../../../equipment/equipment.service';

function getElectrodeType(lot: string | null | undefined): '양극' | '음극' | null {
  if (!lot || lot.length < 5) return null;
  const ch = lot[4].toUpperCase();
  if (ch === 'C') return '양극';
  if (ch === 'A') return '음극';
  return null;
}

@Injectable()
export class PressService {
  constructor(
    @InjectRepository(WorklogPress)
    private readonly worklogPressRepository: Repository<WorklogPress>,
    private readonly equipmentService: EquipmentService,
  ) {}

  async createPressWorklog(projectId: number, dto: CreatePressWorklogDto): Promise<WorklogPress> {
    const worklog = this.worklogPressRepository.create({
      ...dto,
      project: { id: projectId },
    });
    return await this.worklogPressRepository.save(worklog);
  }

  async getWorklogs(projectId: number): Promise<PressWorklogListResponseDto[]> {
    const worklogs = await this.worklogPressRepository.find({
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
        electrodeType: getElectrodeType(worklog.pressLot1),
      };
    });
    return worklogsWithRound.reverse();
  }

  async findWorklogById(worklogId: string) {
    const worklog = await this.worklogPressRepository.findOne({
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

  async updatePressWorklog(worklogId: string, updatePressWorklogDto: UpdatePressWorklogDto): Promise<WorklogPress> {
    const worklog = await this.worklogPressRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }
    Object.assign(worklog, updatePressWorklogDto);

    return await this.worklogPressRepository.save(worklog);
  }

  async deletePressWorklog(worklogId: string): Promise<void> {
    const worklog = await this.worklogPressRepository.findOne({ where: { id: +worklogId } });

    if (!worklog) {
      throw new NotFoundException('작업일지를 찾을 수 없습니다.');
    }
    await this.worklogPressRepository.remove(worklog);
  }
}
