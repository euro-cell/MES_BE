import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayNotEmpty, ArrayUnique, IsArray, IsDateString, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, Min } from 'class-validator';

export class WorklogProjectQueryDto {
  @ApiProperty({ description: '프로젝트 ID' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  projectId: number;
}

export class WorklogFormQueryDto {
  @ApiPropertyOptional({ description: '프로젝트 ID (신규 작성)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  projectId?: number;

  @ApiPropertyOptional({ description: '공정 코드 (신규 작성)' })
  @IsOptional()
  @IsString()
  processCode?: string;

  @ApiPropertyOptional({ description: '작업일지 ID (수정). 지정하면 작성 당시 버전의 폼을 반환' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  worklogId?: number;
}

export class WorklogListQueryDto extends WorklogProjectQueryDto {
  @ApiPropertyOptional({ description: '공정 코드' })
  @IsOptional()
  @IsString()
  processCode?: string;

  @ApiPropertyOptional({ description: '제조 일자 시작 (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ description: '제조 일자 끝 (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class UpdateWorklogDto {
  @ApiProperty({
    description: '필드 key별 값 전체. 반복 블록은 블록 key 이름의 배열',
    example: { worker: '홍길동', viscosity: 3200, materials: [{ materialLot: 'N-001' }] },
  })
  @IsObject()
  values: Record<string, unknown>;
}

export class CreateWorklogDto extends UpdateWorklogDto {
  @ApiProperty({ description: '프로젝트 ID' })
  @IsInt()
  @Min(1)
  projectId: number;

  @ApiProperty({ description: '공정 코드' })
  @IsString()
  @IsNotEmpty()
  processCode: string;
}

export class ExportWorklogsDto {
  @ApiProperty({ description: '내보낼 작업일지 ID 목록', type: [Number] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsInt({ each: true })
  worklogIds: number[];
}
