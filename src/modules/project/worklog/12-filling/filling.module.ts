import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FillingService } from './filling.service';
import { FillingController } from './filling.controller';
import { WorklogFilling } from '../../../../common/entities/worklog/worklog-12-filling.entity';
import { EquipmentModule } from '../../../equipment/equipment.module';

@Module({
  imports: [TypeOrmModule.forFeature([WorklogFilling]), EquipmentModule],
  controllers: [FillingController],
  providers: [FillingService],
})
export class FillingModule {}
