import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { extname } from 'path';
import { IQCExcelFile } from '../../../common/entities/quality/iqc-excel-file.entity';
import { Project } from '../../../common/entities/project/project.entity';
import { RustfsService } from '../../../common/services/rustfs.service';
import { XlsxViewerService } from '../shared/xlsx-viewer/xlsx-viewer.service';

@Injectable()
export class IqcExcelService {
  constructor(
    @InjectRepository(IQCExcelFile)
    private readonly fileRepository: Repository<IQCExcelFile>,
    @InjectRepository(Project)
    private readonly projectRepository: Repository<Project>,
    private readonly rustfsService: RustfsService,
    private readonly xlsxViewerService: XlsxViewerService,
  ) {}

  /** 최근에 올린 파일이 앞에 온다. */
  async findAll(projectId: number) {
    const files = await this.fileRepository.find({
      where: { project: { id: projectId } },
      order: { uploadedAt: 'DESC', id: 'DESC' },
    });
    return files.map((file) => this.toResponse(file));
  }

  async upload(projectId: number, file: Express.Multer.File | undefined, uploadedBy: string | null) {
    if (!file) throw new BadRequestException('업로드된 파일이 없습니다.');
    if (extname(file.originalname).toLowerCase() !== '.xlsx') {
      throw new BadRequestException('xlsx 파일만 업로드할 수 있습니다.');
    }
    const exists = await this.projectRepository.existsBy({ id: projectId });
    if (!exists) throw new NotFoundException(`Project with ID ${projectId} not found`);

    // 열 수 없는 파일은 저장하지 않는다.
    await this.xlsxViewerService.parse(file.buffer);

    const { key } = await this.rustfsService.uploadFile(`iqc-excel/${projectId}`, file);
    const saved = await this.fileRepository.save(
      this.fileRepository.create({
        project: { id: projectId },
        fileName: file.originalname,
        filePath: key,
        fileSize: file.size,
        uploadedBy,
      }),
    );
    return this.toResponse(saved);
  }

  /** 저장한 원본을 읽어 화면 표시용 JSON으로 바꾼다. */
  async preview(id: number) {
    const file = await this.findFile(id);
    const chunks: Buffer[] = [];
    for await (const chunk of await this.rustfsService.getStream(file.filePath)) {
      chunks.push(chunk as Buffer);
    }
    return { workbook: await this.xlsxViewerService.parse(Buffer.concat(chunks)), fileName: file.fileName };
  }

  async remove(id: number): Promise<void> {
    const file = await this.findFile(id);
    await this.rustfsService.delete(file.filePath);
    await this.fileRepository.delete(id);
  }

  private async findFile(id: number): Promise<IQCExcelFile> {
    const file = await this.fileRepository.findOne({ where: { id } });
    if (!file) throw new NotFoundException(`IQC Excel File with ID ${id} not found`);
    return file;
  }

  /** 저장 위치(key)는 내보내지 않는다. */
  private toResponse({ id, fileName, fileSize, uploadedBy, uploadedAt }: IQCExcelFile) {
    return { id: Number(id), fileName, fileSize, uploadedBy, uploadedAt };
  }
}
