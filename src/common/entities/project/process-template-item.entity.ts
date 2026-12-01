import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { ProcessTemplate } from './process-template.entity';

@Entity('process_template_items')
export class ProcessTemplateItem {
  @PrimaryGeneratedColumn()
  id: number;

  @ManyToOne(() => ProcessTemplate, (template) => template.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'template_id' })
  template: ProcessTemplate;

  @Column({ length: 50 })
  group: string;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'simple-array', default: '' })
  types: string[];

  @Column({ type: 'int' })
  order: number;

  /** 작업일지 공정 코드 목록 (worklog_processes.code). 한 생산계획 공정에 여러 작업일지 공정을 연결한다 */
  @Column({ type: 'jsonb', nullable: true })
  processCodes: string[] | null;
}
