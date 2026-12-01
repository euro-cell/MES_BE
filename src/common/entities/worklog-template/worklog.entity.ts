import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Project } from '../project/project.entity';
import { Equipment } from '../equipment/equipment.entity';
import { WorklogTemplate } from './worklog-template.entity';

/** 공정 공용 작업일지. 공통 컬럼은 WorklogBase와 이름/타입이 같다. */
@Entity('worklogs')
export class Worklog {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'date' })
  manufactureDate: Date;

  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;

  @Column({ type: 'varchar', length: 50 })
  worker: string;

  @Column({ type: 'varchar', length: 50 })
  line: string;

  @Column({ type: 'int', nullable: true })
  plant: number | null;

  @ManyToOne(() => Equipment, { nullable: true })
  @JoinColumn({ name: 'plant' })
  plantEquipment: Equipment;

  @Column({ type: 'varchar', length: 20 })
  shift: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  equipmentCheckResult: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  jigNumber: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  equipmentIssue: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  tempHumi: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  cleanCheck: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  safety: string;

  @Column({ type: 'text', nullable: true })
  remark: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  writer: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  reviewer: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  approver: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ type: 'varchar', length: 50, nullable: true })
  createdBy: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  updatedBy: string;

  @Index()
  @Column({ type: 'varchar', length: 50 })
  processCode: string;

  @Column({ type: 'int' })
  templateId: number;

  @ManyToOne(() => WorklogTemplate, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'template_id' })
  template: WorklogTemplate;

  @Index()
  @Column({ type: 'varchar', length: 100, nullable: true })
  productionLot: string | null;

  @Column({ type: 'jsonb', default: {} })
  data: Record<string, unknown>;

  @DeleteDateColumn()
  deletedAt: Date | null;
}
