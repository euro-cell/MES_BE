import { BadRequestException, Controller, Post, UseGuards, UseInterceptors, UploadedFile } from '@nestjs/common';
import * as path from 'path';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiConsumes, ApiBody } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { XlsxViewerService } from '../shared/xlsx-viewer/xlsx-viewer.service';
import { SessionAuthGuard } from '../../../common/guards/session-auth.guard';

@ApiTags('Quality - IQC Proto4 (Univer 없이 ExcelJS 직접 파싱 실험)')
@Controller()
@UseGuards(SessionAuthGuard)
export class IqcProto4Controller {
  constructor(private readonly xlsxViewerService: XlsxViewerService) {}

  @Post('upload')
  @ApiOperation({ summary: 'IQC 엑셀 파일을 ExcelJS로 직접 파싱해 셀 값/서식 JSON으로 반환' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 50 * 1024 * 1024 },
    }),
  )
  async upload(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('업로드된 파일이 없습니다.');
    }
    // multipart 파일명은 Latin-1로 해석되어 들어오므로 UTF-8로 되돌린다.
    const decoded = Buffer.from(file.originalname, 'latin1').toString('utf-8');
    const fileName = decoded.includes('\uFFFD') ? file.originalname : decoded;
    if (path.extname(fileName).toLowerCase() !== '.xlsx') {
      throw new BadRequestException('xlsx 파일만 업로드할 수 있습니다.');
    }
    return { workbook: await this.xlsxViewerService.parse(file.buffer), fileName };
  }
}
