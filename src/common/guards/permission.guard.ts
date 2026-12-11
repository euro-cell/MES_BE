import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
  UnauthorizedException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Menu } from '../entities/shared/menu.entity';
import { MenuPermissionByRole } from '../entities/shared/menu-permission-role.entity';
import { MenuPermissionByUser } from '../entities/shared/menu-permission-user.entity';
import { User } from '../entities/shared/user.entity';
import { UserRole } from '../enums/user.enum';
import { PERMISSION_KEY } from '../decorators/permission.decorator';

@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger(PermissionGuard.name);

  constructor(
    private reflector: Reflector,
    @InjectRepository(Menu) private readonly menuRepo: Repository<Menu>,
    @InjectRepository(MenuPermissionByRole)
    private readonly rolePermRepo: Repository<MenuPermissionByRole>,
    @InjectRepository(MenuPermissionByUser)
    private readonly userPermRepo: Repository<MenuPermissionByUser>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const { method, path } = request;

    // 공개 엔드포인트 (로그인, 회원가입, 상태 확인, 로그아웃)
    const publicPaths = ['/auth/login', '/auth/register', '/auth/status', '/auth/logout'];
    if (publicPaths.some((p) => path.startsWith(p))) return true;

    const requiredPerm = this.reflector.getAllAndOverride<{ menu: string | string[]; action: 'create' | 'update' | 'delete' }>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const user: User = request.user;
    if (!user) throw new UnauthorizedException('세션이 만료되었습니다.');

    if (!requiredPerm) return true;

    if (user.role === UserRole.ADMIN) return true;

    const menus = Array.isArray(requiredPerm.menu) ? requiredPerm.menu : [requiredPerm.menu];
    const canAccess = await Promise.all(
      menus.map(async (menuName) => {
        const menu = await this.menuRepo.findOne({ where: { name: menuName } });
        if (!menu) {
          this.logger.error(`@RequirePermission에 존재하지 않는 메뉴 이름이 지정됨: ${menuName}`);
          throw new InternalServerErrorException('권한 설정 오류입니다. 관리자에게 문의하세요.');
        }

        const userPerm = await this.userPermRepo.findOne({
          where: { user: { id: user.id }, menu: { id: menu.id } },
          relations: { menu: true, user: true },
        });
        if (userPerm && userPerm[`can${capitalize(requiredPerm.action)}`]) return true;

        const rolePerm = await this.rolePermRepo.findOne({
          where: { role: user.role, menu: { id: menu.id } },
          relations: { menu: true },
        });
        if (rolePerm && rolePerm[`can${capitalize(requiredPerm.action)}`]) return true;

        return false;
      }),
    );

    if (canAccess.some((result) => result === true)) return true;

    throw new ForbiddenException('이 작업에 대한 권한이 없습니다.');
  }
}

function capitalize(str: string) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}
