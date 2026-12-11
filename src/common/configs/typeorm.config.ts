import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModuleOptions, TypeOrmOptionsFactory } from '@nestjs/typeorm';
import { SnakeNamingStrategy } from '../utils/snake-naming-strategy.util';

@Injectable()
export class TypeOrmConfig implements TypeOrmOptionsFactory {
  constructor(private readonly configService: ConfigService) {}

  createTypeOrmOptions(connectionName?: string): TypeOrmModuleOptions | Promise<TypeOrmModuleOptions> {
    return {
      type: 'postgres',
      host: this.configService.get('DB_HOST'),
      port: +this.configService.get('DB_PORT'),
      username: this.configService.get('DB_USER'),
      password: this.configService.get('DB_PASS'),
      database: this.configService.get('DB_NAME'),
      entities: [__dirname + '/../entities/**/*{.ts,.js}'],
      synchronize: true,
      dropSchema: false,
      logging: ['error', 'warn'],
      namingStrategy: new SnakeNamingStrategy(),
      poolSize: 10,
      connectTimeoutMS: 5000,
      extra: {
        idleTimeoutMillis: 30000,
      },
    };
  }
}
