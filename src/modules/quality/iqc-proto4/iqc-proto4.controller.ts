import { Controller, Post, UseGuards, UseInterceptors, UploadedFile } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags, ApiOperation, ApiConsumes, ApiBody } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { IqcProto4Service } from './iqc-proto4.service';
import { SessionAuthGuard } from '../../../common/guards/session-auth.guard';

@ApiTags('Quality - IQC Proto4 (Univer 없이 ExcelJS 직접 파싱 실험)')
@Controller()
@UseGuards(SessionAuthGuard)
export class IqcProto4Controller {
  constructor(private readonly iqcProto4Service: IqcProto4Service) {}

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
    return this.iqcProto4Service.uploadAndParse(file);
  }
}
