import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { SessionAuthGuard } from '../../common/guards/session-auth.guard';
import { PermissionGuard } from '../../common/guards/permission.guard';
import { RequirePermission } from '../../common/decorators/permission.decorator';
import { MenuName, PermissionAction } from '../../common/enums/menu.enum';
import { multerConfig } from '../../common/configs/multer.config';
import { CreateWorklogProcessDto, UpdateWorklogProcessDto } from '../../common/dtos/worklog-settings/worklog-process.dto';
import {
  CreateWorklogFieldDto,
  CreateWorklogFieldGroupDto,
  UpdateWorklogFieldDto,
  UpdateWorklogFieldGroupDto,
} from '../../common/dtos/worklog-settings/worklog-field.dto';
import {
  ExpandGroupMappingsDto,
  SaveWorklogMappingsDto,
  UploadWorklogTemplateDto,
} from '../../common/dtos/worklog-settings/worklog-template.dto';
import { WorklogFieldService } from './worklog-field.service';
import { WorklogTemplateService } from './worklog-template.service';
import { WorklogMappingService } from './worklog-mapping.service';

@ApiTags('작업일지 설정')
@UseGuards(SessionAuthGuard, PermissionGuard)
@Controller('worklog-settings')
export class WorklogSettingsController {
  constructor(
    private readonly fieldService: WorklogFieldService,
    private readonly templateService: WorklogTemplateService,
    private readonly mappingService: WorklogMappingService,
  ) {}

  @Get('processes')
  @ApiOperation({ summary: '공정 목록 조회' })
  findProcesses() {
    return this.fieldService.findProcesses();
  }

  @Post('processes')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.CREATE)
  @ApiOperation({ summary: '공정 추가 (시스템 필드 자동 생성)' })
  createProcess(@Body() dto: CreateWorklogProcessDto) {
    return this.fieldService.createProcess(dto);
  }

  @Patch('processes/:code')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.UPDATE)
  @ApiOperation({ summary: '공정 수정' })
  updateProcess(@Param('code') code: string, @Body() dto: UpdateWorklogProcessDto) {
    return this.fieldService.updateProcess(code, dto);
  }

  @Get('processes/:code/fields')
  @ApiOperation({ summary: '필드 목록 조회 (숨김 포함)' })
  findFields(@Param('code') code: string) {
    return this.fieldService.findFields(code);
  }

  @Post('processes/:code/fields')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.CREATE)
  @ApiOperation({ summary: '필드 추가' })
  createField(@Param('code') code: string, @Body() dto: CreateWorklogFieldDto) {
    return this.fieldService.createField(code, dto);
  }

  @Patch('processes/:code/fields/:key')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.UPDATE)
  @ApiOperation({ summary: '필드 수정 및 숨김 (시스템 필드는 이름만 변경 가능)' })
  updateField(@Param('code') code: string, @Param('key') key: string, @Body() dto: UpdateWorklogFieldDto) {
    return this.fieldService.updateField(code, key, dto);
  }

  @Get('processes/:code/field-groups')
  @ApiOperation({ summary: '반복 블록 목록 조회' })
  findGroups(@Param('code') code: string) {
    return this.fieldService.findGroups(code);
  }

  @Post('processes/:code/field-groups')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.CREATE)
  @ApiOperation({ summary: '반복 블록 추가' })
  createGroup(@Param('code') code: string, @Body() dto: CreateWorklogFieldGroupDto) {
    return this.fieldService.createGroup(code, dto);
  }

  @Patch('processes/:code/field-groups/:key')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.UPDATE)
  @ApiOperation({ summary: '반복 블록 수정' })
  updateGroup(@Param('code') code: string, @Param('key') key: string, @Body() dto: UpdateWorklogFieldGroupDto) {
    return this.fieldService.updateGroup(code, key, dto);
  }

  @Get('processes/:code/templates')
  @ApiOperation({ summary: '양식 버전 목록 조회' })
  findTemplates(@Param('code') code: string) {
    return this.templateService.findByProcess(code);
  }

  @Post('processes/:code/templates')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.CREATE)
  @ApiOperation({ summary: '양식 업로드 (draft 버전 생성, active 버전의 매칭 복사)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' }, note: { type: 'string' } }, required: ['file'] },
  })
  @UseInterceptors(FileInterceptor('file', multerConfig))
  upload(
    @Param('code') code: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadWorklogTemplateDto,
    @Req() req: { user?: { name?: string } },
  ) {
    const userName = req.user?.name ?? null;
    return this.templateService.upload(code, file, dto.note, userName);
  }

  @Get('templates/:id/preview')
  @ApiOperation({ summary: '양식 미리보기 (시트별 셀 값, 병합, 열 너비, 행 높이, 수식 여부)' })
  preview(@Param('id', ParseIntPipe) id: number) {
    return this.templateService.preview(id);
  }

  @Get('templates/:id/download')
  @ApiOperation({ summary: '양식 원본 다운로드' })
  async download(@Param('id', ParseIntPipe) id: number, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { stream, fileName } = await this.templateService.download(id);
    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    return stream;
  }

  @Get('templates/:id/mappings')
  @ApiOperation({ summary: '매칭 조회' })
  findMappings(@Param('id', ParseIntPipe) id: number) {
    return this.mappingService.findByTemplate(id);
  }

  @Put('templates/:id/mappings')
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.UPDATE)
  @ApiOperation({ summary: '매칭 일괄 저장 (draft만, 전체 교체)' })
  saveMappings(@Param('id', ParseIntPipe) id: number, @Body() dto: SaveWorklogMappingsDto) {
    return this.mappingService.replace(id, dto);
  }

  @Post('templates/:id/mappings/expand-group')
  @HttpCode(200)
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.UPDATE)
  @ApiOperation({ summary: '반복 블록 매칭 확장 저장 (draft만, 해당 블록의 매칭 교체)' })
  expandGroup(@Param('id', ParseIntPipe) id: number, @Body() dto: ExpandGroupMappingsDto) {
    return this.mappingService.expandGroup(id, dto);
  }

  @Post('templates/:id/activate')
  @HttpCode(200)
  @RequirePermission(MenuName.WORKLOG_SETTINGS, PermissionAction.UPDATE)
  @ApiOperation({ summary: '검증 후 활성화 (기존 active는 retired)' })
  activate(@Param('id', ParseIntPipe) id: number) {
    return this.templateService.activate(id);
  }
}
