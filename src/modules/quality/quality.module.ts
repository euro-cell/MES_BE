import { Module } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import { LqcModule } from './lqc/lqc.module';
import { OqcModule } from './oqc/oqc.module';
import { IqcModule } from './iqc/iqc.module';
import { IqcProto2Module } from './iqc-proto2/iqc-proto2.module';
import { IqcProto3Module } from './iqc-proto3/iqc-proto3.module';
import { IqcProto4Module } from './iqc-proto4/iqc-proto4.module';

@Module({
  imports: [
    RouterModule.register([
      {
        path: 'quality',
        children: [
          { path: 'iqc', module: IqcModule },
          { path: 'lqc', module: LqcModule },
          { path: 'oqc', module: OqcModule },
          { path: 'iqc-proto2', module: IqcProto2Module },
          { path: 'iqc-proto3', module: IqcProto3Module },
          { path: 'iqc-proto4', module: IqcProto4Module },
        ],
      },
    ]),
    IqcModule,
    LqcModule,
    OqcModule,
    IqcProto2Module,
    IqcProto3Module,
    IqcProto4Module,
  ],
})
export class QualityModule {}
