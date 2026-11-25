import { Module } from '@nestjs/common';
import { IqcProto4Service } from './iqc-proto4.service';
import { IqcProto4Controller } from './iqc-proto4.controller';

@Module({
  controllers: [IqcProto4Controller],
  providers: [IqcProto4Service],
})
export class IqcProto4Module {}
