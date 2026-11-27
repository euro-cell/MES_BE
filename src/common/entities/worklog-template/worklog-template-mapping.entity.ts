import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { WorklogTemplate } from './worklog-template.entity';

@Entity('worklog_template_mappings')
export class WorklogTemplateMapping {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column({ type: 'int' })
  templateId: number;

  @ManyToOne(() => WorklogTemplate, (template) => template.mappings, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'template_id' })
  template: WorklogTemplate;

  @Column({ type: 'varchar', length: 50 })
  fieldKey: string;

  @Column({ type: 'varchar', length: 100 })
  sheet: string;

  @Column({ type: 'varchar', length: 10 })
  cell: string;

  /** 반복 블록 순번(0부터). 반복 블록이 아니면 null */
  @Column({ type: 'int', nullable: true })
  repeatIndex: number | null;
}
