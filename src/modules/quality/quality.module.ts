import { Module } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import { LqcModule } from './lqc/lqc.module';
import { OqcModule } from './oqc/oqc.module';
import { IqcModule } from './iqc/iqc.module';
import { IqcExcelModule } from './iqc-excel/iqc-excel.module';

@Module({
  imports: [
    RouterModule.register([
      {
        path: 'quality',
        children: [
          { path: 'iqc', module: IqcModule },
          { path: 'iqc-excel', module: IqcExcelModule },
          { path: 'lqc', module: LqcModule },
          { path: 'oqc', module: OqcModule },
        ],
      },
    ]),
    IqcModule,
    IqcExcelModule,
    LqcModule,
    OqcModule,
  ],
})
export class QualityModule {}
