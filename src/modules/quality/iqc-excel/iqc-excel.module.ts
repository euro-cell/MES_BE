import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IqcExcelService } from './iqc-excel.service';
import { IqcExcelController } from './iqc-excel.controller';
import { IQCExcelFile } from '../../../common/entities/quality/iqc-excel-file.entity';
import { Project } from '../../../common/entities/project/project.entity';
import { XlsxViewerModule } from '../shared/xlsx-viewer/xlsx-viewer.module';

@Module({
  imports: [TypeOrmModule.forFeature([IQCExcelFile, Project]), XlsxViewerModule],
  controllers: [IqcExcelController],
  providers: [IqcExcelService],
})
export class IqcExcelModule {}
