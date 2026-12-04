import { Controller, Delete, Get, Param, ParseIntPipe, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { IqcExcelService } from './iqc-excel.service';
import { multerConfig } from '../../../common/configs/multer.config';
import { SessionAuthGuard } from '../../../common/guards/session-auth.guard';
import { PermissionGuard } from '../../../common/guards/permission.guard';
import { RequirePermission } from '../../../common/decorators/permission.decorator';
import { MenuName, PermissionAction } from '../../../common/enums/menu.enum';
import { User } from '../../../common/entities/shared/user.entity';

/** 그림과 첨부가 많은 엑셀은 기본 업로드 제한(10MB)을 넘는다. */
const MAX_EXCEL_SIZE = 50 * 1024 * 1024;

@ApiTags('Quality - IQC Excel')
@Controller()
@UseGuards(SessionAuthGuard, PermissionGuard)
export class IqcExcelController {
  constructor(private readonly iqcExcelService: IqcExcelService) {}

  @Get('project/:projectId')
  @ApiOperation({ summary: 'IQC 엑셀 파일 목록 조회' })
  async findAll(@Param('projectId', ParseIntPipe) projectId: number) {
    return this.iqcExcelService.findAll(projectId);
  }

  @Post('project/:projectId')
  @RequirePermission(MenuName.IQC, PermissionAction.CREATE)
  @ApiOperation({ summary: 'IQC 엑셀 파일 업로드 (xlsx)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(FileInterceptor('file', { ...multerConfig, limits: { fileSize: MAX_EXCEL_SIZE } }))
  async upload(@Param('projectId', ParseIntPipe) projectId: number, @UploadedFile() file: Express.Multer.File, @Req() req: Request) {
    const user = req.user as User | undefined;
    return this.iqcExcelService.upload(projectId, file, user?.name ?? null);
  }

  @Get('files/:id/preview')
  @ApiOperation({ summary: 'IQC 엑셀 파일 보기 (셀 값/서식 JSON)' })
  async preview(@Param('id', ParseIntPipe) id: number) {
    return this.iqcExcelService.preview(id);
  }

  @Delete('files/:id')
  @RequirePermission(MenuName.IQC, PermissionAction.DELETE)
  @ApiOperation({ summary: 'IQC 엑셀 파일 삭제' })
  async remove(@Param('id', ParseIntPipe) id: number) {
    return this.iqcExcelService.remove(id);
  }
}
