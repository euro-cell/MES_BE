import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { SessionAuthGuard } from '../../../common/guards/session-auth.guard';
import { PermissionGuard } from '../../../common/guards/permission.guard';
import { RequirePermission } from '../../../common/decorators/permission.decorator';
import { MenuName, PermissionAction } from '../../../common/enums/menu.enum';
import {
  CreateWorklogDto,
  ExportWorklogsDto,
  UpdateWorklogDto,
  WorklogFormQueryDto,
  WorklogListQueryDto,
  WorklogProjectQueryDto,
} from '../../../common/dtos/worklog-v2/worklog.dto';
import { WorklogV2Service } from './worklog-v2.service';
import { WorklogExportService } from './worklog-export.service';

type RequestWithUser = { user?: { name?: string } };

@ApiTags('작업일지 (공용)')
@UseGuards(SessionAuthGuard, PermissionGuard)
@Controller('worklogs')
export class WorklogV2Controller {
  constructor(
    private readonly worklogService: WorklogV2Service,
    private readonly exportService: WorklogExportService,
  ) {}

  @Get('processes')
  @ApiOperation({ summary: '프로젝트에서 사용하는 작업일지 공정 목록' })
  getProcesses(@Query() query: WorklogProjectQueryDto) {
    return this.worklogService.getProjectProcesses(query.projectId);
  }

  @Get('form')
  @ApiOperation({ summary: '입력 폼 정의 (projectId+processCode: active 버전, worklogId: 작성 당시 버전)' })
  getForm(@Query() query: WorklogFormQueryDto) {
    return this.worklogService.getForm(query);
  }

  @Get()
  @ApiOperation({ summary: '작업일지 목록' })
  findAll(@Query() query: WorklogListQueryDto) {
    return this.worklogService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: '작업일지 상세' })
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.worklogService.findOne(id);
  }

  @Post()
  @RequirePermission(MenuName.WORKLOG, PermissionAction.CREATE)
  @ApiOperation({ summary: '작업일지 작성 (양식 버전은 서버가 active로 지정)' })
  create(@Body() dto: CreateWorklogDto, @Req() req: RequestWithUser) {
    return this.worklogService.create(dto, req.user?.name ?? null);
  }

  @Post('export')
  @HttpCode(200)
  @RequirePermission(MenuName.WORKLOG, PermissionAction.CREATE)
  @ApiOperation({ summary: '작업일지 Excel 내보내기 (작업일지별 시트)' })
  async export(@Body() dto: ExportWorklogsDto, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { buffer, filename } = await this.exportService.export(dto.worklogIds);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${encodeURIComponent(filename)}"`,
      'Access-Control-Expose-Headers': 'Content-Disposition',
    });
    return new StreamableFile(buffer);
  }

  @Patch(':id')
  @RequirePermission(MenuName.WORKLOG, PermissionAction.UPDATE)
  @ApiOperation({ summary: '작업일지 수정 (작성 당시 버전 기준)' })
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateWorklogDto, @Req() req: RequestWithUser) {
    return this.worklogService.update(id, dto, req.user?.name ?? null);
  }

  @Delete(':id')
  @RequirePermission(MenuName.WORKLOG, PermissionAction.DELETE)
  @ApiOperation({ summary: '작업일지 삭제 (soft delete)' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.worklogService.remove(id);
  }
}
