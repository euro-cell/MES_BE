import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Project } from '../project/project.entity';

/** 프로젝트에 올린 IQC 엑셀 원본. 파일은 RustFS에 있고 열 때마다 변환한다. */
@Entity('iqc_excel_file')
export class IQCExcelFile {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: number;

  @ManyToOne(() => Project, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Project;

  @Column({ type: 'varchar', length: 255 })
  fileName: string;

  @Column({ type: 'varchar', length: 500 })
  filePath: string;

  @Column({ type: 'int' })
  fileSize: number;

  @Column({ type: 'varchar', length: 50, nullable: true })
  uploadedBy: string | null;

  @CreateDateColumn()
  uploadedAt: Date;
}
