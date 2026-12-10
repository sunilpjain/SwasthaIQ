import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { PickListCustom } from '@swasthyaiq/shared';
import { Audit } from '../audit/audit.interceptor';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { parsePickListId, parsePickListUpdate, PickListsService } from './pick-lists.service';

/** DIG-107: the doctor's own tap-to-add lists in the consult. Doctors only. */
@ApiTags('clinic')
@ApiBearerAuth()
@Roles('doctor')
@Controller('me/pick-lists')
export class PickListsController {
  constructor(private readonly lists: PickListsService) {}

  /** Only the lists the doctor changed; any other list is as built. */
  @Get()
  list(@CurrentUser() user: AuthUser): Promise<PickListCustom[]> {
    return this.lists.list(user);
  }

  /**
   * Body: `hidden` (built-in labels removed), `added` (own options), `order` (labels) and
   * `updatedAt` (when the doctor made the change). A newer stored change wins; the answer is what
   * is stored. Empty lists restore the built-ins.
   */
  @Put(':list')
  @Audit('pick_list.update')
  save(
    @CurrentUser() user: AuthUser,
    @Param('list') list: string,
    @Body() body: unknown,
  ): Promise<PickListCustom> {
    return this.lists.save(user, parsePickListId(list), parsePickListUpdate(body));
  }
}
