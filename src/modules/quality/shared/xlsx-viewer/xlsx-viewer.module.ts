import { Module } from '@nestjs/common';
import { XlsxViewerService } from './xlsx-viewer.service';

/** xlsx를 화면 표시용 JSON으로 바꾸는 공용 모듈 */
@Module({
  providers: [XlsxViewerService],
  exports: [XlsxViewerService],
})
export class XlsxViewerModule {}
