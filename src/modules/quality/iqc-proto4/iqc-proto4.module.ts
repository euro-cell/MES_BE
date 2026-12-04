import { Module } from '@nestjs/common';
import { IqcProto4Controller } from './iqc-proto4.controller';
import { XlsxViewerModule } from '../shared/xlsx-viewer/xlsx-viewer.module';

@Module({
  imports: [XlsxViewerModule],
  controllers: [IqcProto4Controller],
})
export class IqcProto4Module {}
