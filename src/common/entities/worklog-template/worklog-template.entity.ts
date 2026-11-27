import { Column, CreateDateColumn, Entity, Index, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { WorklogTemplateStatus } from '../../enums/worklog.enum';
import { WorklogTemplateMapping } from './worklog-template-mapping.entity';

@Entity('worklog_templates')
@Unique(['processCode', 'version'])
@Index('uq_worklog_templates_active', ['processCode'], { unique: true, where: `status = 'active'` })
export class WorklogTemplate {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 50 })
  processCode: string;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'varchar', length: 500 })
  fileKey: string;

  @Column({ type: 'varchar', length: 255 })
  originalName: string;

  @Column({ type: 'varchar', length: 20, default: WorklogTemplateStatus.DRAFT })
  status: WorklogTemplateStatus;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  createdBy: string | null;

  @Column({ type: 'timestamp', nullable: true })
  activatedAt: Date | null;

  @OneToMany(() => WorklogTemplateMapping, (mapping) => mapping.template)
  mappings: WorklogTemplateMapping[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
