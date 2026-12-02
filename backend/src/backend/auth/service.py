import re
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import (
    AuditLog,
    Group,
    GroupElder,
    GroupHelper,
    InviteToken,
    RefreshToken,
    RoleEnum,
    User,
)
from backend.auth.schemas import GroupAdminSummaryResponse, UserResponse
from backend.auth.security import create_access_token, generate_random_token, hash_token


class AuthService:
    def __init__(
        self,
        session: AsyncSession,
        jwt_secret_key: str = "",
        jwt_algorithm: str = "HS256",
        access_token_expire_minutes: int = 15,
        refresh_token_expire_days: int = 30,
        invite_ttl_days: int = 7,
        admin_telegram_ids: str | None = None,
    ) -> None:
        self.session = session
        self.jwt_secret_key = jwt_secret_key
        self.jwt_algorithm = jwt_algorithm
        self.access_token_expire_minutes = access_token_expire_minutes
        self.refresh_token_expire_days = refresh_token_expire_days
        self.invite_ttl_days = invite_ttl_days
        self.admin_telegram_ids = admin_telegram_ids

    def _bootstrap_admin_ids(self) -> set[int]:
        """Parse ADMIN_TELEGRAM_IDS into a set of Telegram user IDs."""
        if not self.admin_telegram_ids:
            return set()
        return {
            int(token)
            for token in re.split(r"[\s,;]+", self.admin_telegram_ids)
            if token.strip().isdigit()
        }

    async def get_or_create_user(
        self,
        telegram_id: int,
        display_name: str | None = None,
        username: str | None = None,
        photo_url: str | None = None,
        invite_token: str | None = None,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> tuple[User, str, str]:
        """Authenticate or register a user by telegram_id with optional invite."""
        # Validate the invite before touching users: an expired or revoked link
        # must never leave a half-registered account behind.
        if invite_token:
            await self._resolve_invite(invite_token)

        stmt = select(User).where(User.telegram_id == telegram_id)
        result = await self.session.execute(stmt)
        user = result.scalar_one_or_none()

        if user is None:
            user = User(
                telegram_id=telegram_id,
                role=RoleEnum.STUDENT.value,
                display_name=display_name,
                username=username,
                photo_url=photo_url,
                token_version=1,
            )
            self.session.add(user)
            await self.session.flush()
        else:
            if display_name:
                user.display_name = display_name
            if username:
                user.username = username
            if photo_url:
                user.photo_url = photo_url

        # Apply invite token if provided
        if invite_token:
            await self._apply_invite(user, invite_token)

        self._sync_bootstrap_admin(user, telegram_id)

        # Issue refresh token
        raw_refresh_token = generate_random_token(32)
        family_id = uuid.uuid4()
        now = datetime.now(UTC)
        expires_at = now + timedelta(days=self.refresh_token_expire_days)

        refresh_record = RefreshToken(
            user_id=user.id,
            token_hash=hash_token(raw_refresh_token),
            family_id=family_id,
            is_revoked=False,
            expires_at=expires_at,
            user_agent=user_agent,
            ip_address=ip_address,
        )
        self.session.add(refresh_record)

        audit = AuditLog(
            user_id=user.id,
            event="LOGIN",
            details=f"Login via Telegram (telegram_id={telegram_id})",
            ip_address=ip_address,
        )
        self.session.add(audit)
        await self.session.commit()

        access_token = create_access_token(
            subject=str(user.id),
            role=user.role,
            token_version=user.token_version,
            secret_key=self.jwt_secret_key,
            expires_minutes=self.access_token_expire_minutes,
            algorithm=self.jwt_algorithm,
        )

        return user, access_token, raw_refresh_token

    async def _get_invite(
        self, raw_invite_token: str, *, for_update: bool = False
    ) -> InviteToken | None:
        """Look up an invite strictly by the hash of its raw token.

        The database identifier is never accepted as a token: otherwise anyone
        who learns an invite UUID (logs, screenshots, browser history) could join.
        """
        stmt = select(InviteToken).where(
            InviteToken.token_hash == hash_token(raw_invite_token)
        )
        if for_update:
            stmt = stmt.with_for_update()
        return (await self.session.execute(stmt)).scalar_one_or_none()

    @staticmethod
    def _require_usable_invite(
        invite: InviteToken | None, now: datetime
    ) -> InviteToken:
        """Return a valid invite or raise; never returns ``None``."""
        if invite is None or invite.is_revoked:
            raise ValueError("Ссылка-приглашение недействительна или отозвана")
        if invite.expires_at <= now:
            raise ValueError("Срок действия ссылки-приглашения истёк")
        return invite

    async def _resolve_invite(self, raw_invite_token: str) -> InviteToken:
        """Validate an invite before a user account is created or changed."""
        invite = await self._get_invite(raw_invite_token)
        return self._require_usable_invite(invite, datetime.now(UTC))

    async def preview_invite(
        self, raw_invite_token: str
    ) -> tuple[InviteToken, str | None, str | None]:
        """Describe an invite without consuming it or touching the user."""
        invite = self._require_usable_invite(
            await self._get_invite(raw_invite_token), datetime.now(UTC)
        )
        group_name = invite.group_name
        if invite.group_id is not None:
            group = await self.session.get(Group, invite.group_id)
            if group is None or group.deleted_at is not None:
                raise ValueError("Группа этого приглашения больше не существует")
            group_name = group.name
        elder_name = None
        if invite.created_by_user_id is not None:
            creator = await self.session.get(User, invite.created_by_user_id)
            if creator is not None:
                elder_name = creator.display_name or creator.username
        return invite, group_name, elder_name

    def _sync_bootstrap_admin(self, user: User, telegram_id: int) -> None:
        """Grant the admin role to listed IDs and revoke it when delisted."""
        is_listed = telegram_id in self._bootstrap_admin_ids()

        if is_listed and not user.is_bootstrap_admin:
            user.is_bootstrap_admin = True
            if user.role != RoleEnum.ADMIN.value:
                user.role = RoleEnum.ADMIN.value
                user.token_version += 1
            self.session.add(
                AuditLog(
                    user_id=user.id,
                    event="ADMIN_BOOTSTRAP",
                    details=(
                        f"Admin role granted by ADMIN_TELEGRAM_IDS ({telegram_id})"
                    ),
                )
            )
            return

        if not is_listed and user.is_bootstrap_admin:
            user.is_bootstrap_admin = False
            if user.role == RoleEnum.ADMIN.value:
                user.role = RoleEnum.STUDENT.value
            user.token_version += 1
            self.session.add(
                AuditLog(
                    user_id=user.id,
                    event="ADMIN_BOOTSTRAP_REVOKE",
                    details=(
                        "Admin role revoked: Telegram ID is no longer listed in "
                        f"ADMIN_TELEGRAM_IDS ({telegram_id})"
                    ),
                )
            )

    async def _apply_invite(
        self,
        user: User,
        raw_invite_token: str,
        *,
        reject_existing_elder: bool = False,
    ) -> None:
        """Validate and apply an invite token to a user.

        An elder who follows their own group link keeps the elder role: a
        student invite must never leave the group without an elder. The web
        join endpoint reports this as an error instead of silently ignoring it.
        """
        invite = self._require_usable_invite(
            await self._get_invite(raw_invite_token, for_update=True),
            datetime.now(UTC),
        )

        target_group_id = invite.group_id
        if target_group_id is None and invite.group_name:
            group_stmt = select(Group).where(
                Group.name == invite.group_name, Group.deleted_at.is_(None)
            )
            group_res = await self.session.execute(group_stmt)
            group = group_res.scalar_one_or_none()
            if not group:
                group = Group(name=invite.group_name)
                self.session.add(group)
                await self.session.flush()
            target_group_id = group.id
        elif target_group_id is not None:
            group = await self.session.get(Group, target_group_id)
            if group is None or group.deleted_at is not None:
                raise ValueError("Группа этого приглашения больше не существует")

        if user.group_id == target_group_id and user.role == RoleEnum.ELDER.value:
            if reject_existing_elder:
                raise ValueError("Вы уже являетесь старостой этой группы")
            return

        if user.group_id is not None and user.group_id != target_group_id:
            if invite.role == RoleEnum.HELPER.value and target_group_id is not None:
                existing_stmt = select(GroupHelper).where(
                    GroupHelper.group_id == target_group_id,
                    GroupHelper.user_id == user.id,
                )
                existing = (
                    await self.session.execute(existing_stmt)
                ).scalar_one_or_none()
                if not existing:
                    self.session.add(
                        GroupHelper(group_id=target_group_id, user_id=user.id)
                    )
                user.token_version += 1
                invite.activations_count += 1
                if invite.is_single_use:
                    invite.is_revoked = True
                return
            raise ValueError(
                "Вы уже состоите в другой группе. Сначала покиньте текущую группу."
            )

        if target_group_id is None:
            raise ValueError("Приглашение не привязано к учебной группе")

        if user.group_id is not None:
            # Already a member: joining again must not demote or duplicate anything.
            return

        user.group_id = target_group_id
        # A platform admin keeps the admin role: joining a group must not demote.
        if user.role != RoleEnum.ADMIN.value:
            user.role = invite.role
        if invite.subgroup_number is not None:
            user.subgroup_number = invite.subgroup_number

        # Invalidate any existing JWT sessions if user's role changed
        user.token_version += 1

        invite.activations_count += 1
        if invite.is_single_use:
            invite.is_revoked = True

    async def apply_invite_to_user(self, user: User, raw_invite_token: str) -> User:
        """Apply an invite to an already authenticated user and commit."""
        await self._apply_invite(user, raw_invite_token, reject_existing_elder=True)
        audit = AuditLog(
            user_id=user.id,
            event="INVITE_APPLIED",
            details=(
                f"Invite applied to user (group_id={user.group_id}, role={user.role})"
            ),
        )
        self.session.add(audit)
        await self.session.commit()
        return user

    async def rotate_refresh_token(
        self,
        raw_refresh_token: str,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> tuple[User, str, str]:
        """Perform Refresh Token Rotation (RTR) with Reuse Detection."""
        token_hash = hash_token(raw_refresh_token)
        stmt = (
            select(RefreshToken)
            .where(RefreshToken.token_hash == token_hash)
            .with_for_update()
        )
        result = await self.session.execute(stmt)
        token_record = result.scalar_one_or_none()

        if token_record is None:
            raise PermissionError("Refresh token not found")

        # REUSE DETECTION: already revoked token presented
        if token_record.is_revoked:
            family_id = token_record.family_id
            user_id = token_record.user_id

            family_stmt = select(RefreshToken).where(
                RefreshToken.family_id == family_id
            )
            family_res = await self.session.execute(family_stmt)
            for rec in family_res.scalars().all():
                rec.is_revoked = True

            user_stmt = select(User).where(User.id == user_id).with_for_update()
            user_res = await self.session.execute(user_stmt)
            user = user_res.scalar_one()
            user.token_version += 1

            audit = AuditLog(
                user_id=user.id,
                event="SECURITY_ALERT_REFRESH_REUSE",
                details=(
                    f"Compromised family {family_id} revoked due to reuse detection"
                ),
                ip_address=ip_address,
            )
            self.session.add(audit)
            # Guarantee revocation and security alert persist in DB even on error
            await self.session.commit()

            raise PermissionError(
                "Compromised token reuse detected: all sessions revoked"
            )

        now = datetime.now(UTC)
        if token_record.expires_at <= now:
            token_record.is_revoked = True
            await self.session.commit()
            raise PermissionError("Refresh token expired")

        token_record.is_revoked = True

        user_stmt = select(User).where(User.id == token_record.user_id)
        user_res = await self.session.execute(user_stmt)
        user = user_res.scalar_one()

        new_raw_refresh = generate_random_token(32)
        new_expires_at = now + timedelta(days=self.refresh_token_expire_days)

        new_record = RefreshToken(
            user_id=user.id,
            token_hash=hash_token(new_raw_refresh),
            family_id=token_record.family_id,
            is_revoked=False,
            expires_at=new_expires_at,
            user_agent=user_agent,
            ip_address=ip_address,
        )
        self.session.add(new_record)

        audit = AuditLog(
            user_id=user.id,
            event="REFRESH",
            details="Token rotated successfully",
            ip_address=ip_address,
        )
        self.session.add(audit)
        await self.session.commit()

        new_access_token = create_access_token(
            subject=str(user.id),
            role=user.role,
            token_version=user.token_version,
            secret_key=self.jwt_secret_key,
            expires_minutes=self.access_token_expire_minutes,
            algorithm=self.jwt_algorithm,
        )

        return user, new_access_token, new_raw_refresh

    async def logout_user(
        self,
        user: User,
        raw_refresh_token: str | None = None,
        ip_address: str | None = None,
    ) -> None:
        """Logout user: increment token_version and revoke refresh token family."""
        user.token_version += 1

        if raw_refresh_token:
            token_hash = hash_token(raw_refresh_token)
            stmt = select(RefreshToken).where(RefreshToken.token_hash == token_hash)
            result = await self.session.execute(stmt)
            token_record = result.scalar_one_or_none()
            if token_record:
                family_stmt = select(RefreshToken).where(
                    RefreshToken.family_id == token_record.family_id
                )
                family_res = await self.session.execute(family_stmt)
                for rec in family_res.scalars().all():
                    rec.is_revoked = True

        audit = AuditLog(
            user_id=user.id,
            event="LOGOUT",
            details="User logged out and token_version incremented",
            ip_address=ip_address,
        )
        self.session.add(audit)
        await self.session.commit()

    async def create_group_self_service(
        self,
        creator: User,
        name: str,
        faculty: str | None = None,
        university: str | None = None,
    ) -> Group:
        """Self-service creation of a group: creator becomes elder."""
        if creator.group_id is not None and creator.role != RoleEnum.ADMIN.value:
            raise ValueError(
                "Пользователь уже состоит в группе. Сначала покиньте текущую группу."
            )

        univ_cond = (
            Group.university == university
            if university is not None
            else Group.university.is_(None)
        )
        stmt = select(Group).where(
            Group.name == name, univ_cond, Group.deleted_at.is_(None)
        )
        existing = (await self.session.execute(stmt)).scalar_one_or_none()
        if existing:
            raise ValueError(f"Group '{name}' already exists")

        group = Group(name=name, faculty=faculty, university=university)
        self.session.add(group)
        await self.session.flush()

        creator.group_id = group.id
        # An admin creating a group stays a platform admin.
        if creator.role != RoleEnum.ADMIN.value:
            creator.role = RoleEnum.ELDER.value
        creator.token_version += 1

        audit = AuditLog(
            user_id=creator.id,
            event="GROUP_CREATE",
            details=f"Self-service group created: '{name}'",
        )
        self.session.add(audit)
        await self.session.commit()
        return group

    async def leave_group(self, user: User) -> User:
        """Leave current group.

        If elder, requires transferring role first or being sole member.
        """
        if user.group_id is None:
            raise ValueError("Вы не состоите ни в одной группе.")

        if user.role == RoleEnum.ELDER.value:
            count_stmt = select(func.count(User.id)).where(
                User.group_id == user.group_id, User.id != user.id
            )
            count_res = await self.session.execute(count_stmt)
            other_count = count_res.scalar_one()
            if other_count > 0:
                raise ValueError(
                    "Вы староста группы. Перед выходом передайте права "
                    "старосты другому студенту."
                )

        old_group_id = user.group_id
        user.group_id = None
        user.subgroup_number = None
        if user.role != RoleEnum.ADMIN.value:
            user.role = RoleEnum.STUDENT.value
        user.token_version += 1

        audit = AuditLog(
            user_id=user.id,
            event="GROUP_LEAVE",
            details=f"User left group {old_group_id}",
        )
        self.session.add(audit)
        await self.session.commit()
        return user

    async def create_invite(
        self,
        creator: User,
        role: str,
        group_id: uuid.UUID | None = None,
        group_name: str | None = None,
        subgroup_number: int | None = None,
        is_single_use: bool = False,
    ) -> tuple[InviteToken, str]:
        """Create an invite token that expires after the configured TTL."""
        raw_token = generate_random_token(32)
        now = datetime.now(UTC)
        invite = InviteToken(
            token_hash=hash_token(raw_token),
            group_id=group_id,
            group_name=group_name,
            role=role,
            subgroup_number=subgroup_number,
            is_single_use=is_single_use,
            is_revoked=False,
            expires_at=now + timedelta(days=self.invite_ttl_days),
            created_by_user_id=creator.id,
        )
        self.session.add(invite)

        audit = AuditLog(
            user_id=creator.id,
            event="INVITE_CREATE",
            details=(
                f"Created invite: role={role}, subgroup={subgroup_number}, "
                f"single_use={is_single_use}"
            ),
        )
        self.session.add(audit)
        await self.session.commit()
        return invite, raw_token

    async def list_group_users(self, actor: User) -> list[User]:
        """List users visible to an elder (own group) or an admin (everyone)."""
        stmt = select(User).order_by(User.created_at, User.telegram_id)
        if actor.role != RoleEnum.ADMIN.value:
            if actor.group_id is None:
                return []
            stmt = stmt.where(User.group_id == actor.group_id)
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def set_user_role(self, actor: User, target_id: uuid.UUID, role: str) -> User:
        """Change a group member role; a new elder replaces the previous one."""
        if role not in (
            RoleEnum.ELDER.value,
            RoleEnum.STUDENT.value,
            RoleEnum.HELPER.value,
        ):
            msg = "Only elder, helper and student roles can be assigned"
            raise ValueError(msg)

        stmt = select(User).where(User.id == target_id).with_for_update()
        target = (await self.session.execute(stmt)).scalar_one_or_none()
        if target is None:
            raise LookupError("User not found")

        if target.role == RoleEnum.ADMIN.value:
            raise PermissionError("Нельзя изменить роль администратора платформы")

        if actor.role != RoleEnum.ADMIN.value and (
            actor.group_id is None or target.group_id != actor.group_id
        ):
            raise PermissionError("Cannot change role of another group member")

        if role == RoleEnum.ELDER.value and target.group_id is not None:
            elders = await self.session.execute(
                select(User).where(
                    User.group_id == target.group_id,
                    User.role == RoleEnum.ELDER.value,
                )
            )
            for other in elders.scalars():
                if other.id != target.id:
                    other.role = RoleEnum.STUDENT.value

        target.role = role
        target.token_version += 1
        self.session.add(
            AuditLog(
                user_id=actor.id,
                event="ROLE_CHANGE",
                details=f"Set role={role} for user {target_id}",
            )
        )
        await self.session.commit()
        return target

    async def revoke_invite(self, user: User, invite_id: uuid.UUID) -> None:
        """Revoke an invite link."""
        stmt = select(InviteToken).where(InviteToken.id == invite_id).with_for_update()
        invite = (await self.session.execute(stmt)).scalar_one_or_none()
        if not invite:
            raise ValueError("Invite not found")

        if user.role != RoleEnum.ADMIN.value and invite.group_id != user.group_id:
            raise PermissionError("Cannot revoke invite of another group")

        invite.is_revoked = True
        audit = AuditLog(
            user_id=user.id,
            event="INVITE_REVOKE",
            details=f"Revoked invite id={invite_id}",
        )
        self.session.add(audit)
        await self.session.commit()

    async def soft_delete_group(self, actor: User, group_id: uuid.UUID) -> Group:
        """Soft delete a group, preserving its historical data."""
        if actor.role != RoleEnum.ADMIN.value:
            raise PermissionError("Only admin may delete a group")

        stmt = select(Group).where(Group.id == group_id, Group.deleted_at.is_(None))
        group = (await self.session.execute(stmt)).scalar_one_or_none()
        if not group:
            raise LookupError("Group not found")

        group.deleted_at = datetime.now(UTC)

        invites_stmt = select(InviteToken).where(
            InviteToken.group_id == group_id, InviteToken.is_revoked.is_(False)
        )
        for invite in (await self.session.execute(invites_stmt)).scalars().all():
            invite.is_revoked = True

        # Detach members so a deleted group cannot trap them in a hidden group.
        members_stmt = select(User).where(User.group_id == group_id)
        for member in (await self.session.execute(members_stmt)).scalars().all():
            member.group_id = None
            member.subgroup_number = None
            if member.role != RoleEnum.ADMIN.value:
                member.role = RoleEnum.STUDENT.value
            member.token_version += 1

        await self.session.execute(
            delete(GroupHelper).where(GroupHelper.group_id == group_id)
        )
        await self.session.execute(
            delete(GroupElder).where(GroupElder.group_id == group_id)
        )

        audit = AuditLog(
            user_id=actor.id,
            event="GROUP_DELETE",
            details={
                "message": f"Soft-deleted group '{group.name}'",
                "group_id": str(group_id),
            },
        )
        self.session.add(audit)
        await self.session.commit()
        return group

    async def list_all_groups_summary(
        self, actor: User
    ) -> list[GroupAdminSummaryResponse]:
        """List all active groups with counts for superadmin."""
        if actor.role != RoleEnum.ADMIN.value:
            raise PermissionError("Admin role required")

        groups = list(
            (
                await self.session.execute(
                    select(Group)
                    .where(Group.deleted_at.is_(None))
                    .order_by(Group.name.asc())
                )
            )
            .scalars()
            .all()
        )

        elders = (
            await self.session.execute(
                select(User).where(User.role == RoleEnum.ELDER.value)
            )
        ).scalars()
        elder_by_group = {u.group_id: u for u in elders if u.group_id is not None}

        # Include linked cross-group elders from group_elders
        # when a group lacks a primary elder
        cross_elders = (
            await self.session.execute(
                select(GroupElder.group_id, User).join(
                    User, User.id == GroupElder.user_id
                )
            )
        ).all()
        for group_id, elder_user in cross_elders:
            if group_id not in elder_by_group:
                elder_by_group[group_id] = elder_user

        helper_links = (
            await self.session.execute(
                select(GroupHelper.group_id, User).join(
                    User, User.id == GroupHelper.user_id
                )
            )
        ).all()
        helpers_by_group: dict[uuid.UUID, dict[uuid.UUID, User]] = {}
        for group_id, helper_user in helper_links:
            helpers_by_group.setdefault(group_id, {})[helper_user.id] = helper_user

        member_helpers = (
            await self.session.execute(
                select(User).where(User.role == RoleEnum.HELPER.value)
            )
        ).scalars()
        for helper_user in member_helpers:
            if helper_user.group_id is None:
                continue
            helpers_by_group.setdefault(helper_user.group_id, {})[helper_user.id] = (
                helper_user
            )

        student_counts = dict(
            (
                await self.session.execute(
                    select(User.group_id, func.count(User.id))
                    .where(
                        User.role == RoleEnum.STUDENT.value,
                        User.group_id.isnot(None),
                    )
                    .group_by(User.group_id)
                )
            ).all()
        )

        return [
            GroupAdminSummaryResponse(
                id=grp.id,
                name=grp.name,
                faculty=grp.faculty,
                university=grp.university,
                created_at=grp.created_at,
                elder=(
                    UserResponse.model_validate(elder_by_group[grp.id])
                    if grp.id in elder_by_group
                    else None
                ),
                helpers=[
                    UserResponse.model_validate(helper)
                    for helper in helpers_by_group.get(grp.id, {}).values()
                ],
                students_count=student_counts.get(grp.id, 0),
            )
            for grp in groups
        ]

    async def set_group_elder(
        self, actor: User, group_id: uuid.UUID, user_id: uuid.UUID
    ) -> User:
        """Assign or replace the elder of a group directly (admin action)."""
        if actor.role != RoleEnum.ADMIN.value:
            raise PermissionError("Admin role required")

        user_stmt = select(User).where(User.id == user_id).with_for_update()
        target = (await self.session.execute(user_stmt)).scalar_one_or_none()
        if not target:
            raise LookupError("User not found")
        if target.role == RoleEnum.ADMIN.value:
            raise PermissionError("Нельзя изменить роль администратора платформы")

        old_elders_stmt = select(User).where(
            User.group_id == group_id, User.role == RoleEnum.ELDER.value
        )
        old_elders = (await self.session.execute(old_elders_stmt)).scalars().all()
        for old in old_elders:
            if old.id != target.id:
                old.role = RoleEnum.STUDENT.value

        target.role = RoleEnum.ELDER.value
        target.group_id = group_id
        target.token_version = (target.token_version or 0) + 1

        self.session.add(
            AuditLog(
                user_id=actor.id,
                event="ADMIN_SET_ELDER",
                details=f"Assigned user {user_id} as elder of group {group_id}",
            )
        )
        await self.session.commit()
        return target

    async def _require_active_group(self, group_id: uuid.UUID) -> Group:
        """Return an existing group that was not soft-deleted."""
        stmt = select(Group).where(Group.id == group_id, Group.deleted_at.is_(None))
        group = (await self.session.execute(stmt)).scalar_one_or_none()
        if group is None:
            raise LookupError("Group not found")
        return group

    async def add_group_helper(
        self, actor: User, group_id: uuid.UUID, user_id: uuid.UUID
    ) -> GroupHelper:
        """Assign a student to be a helper for a specific group."""
        if actor.role != RoleEnum.ADMIN.value and (
            actor.role != RoleEnum.ELDER.value or actor.group_id != group_id
        ):
            raise PermissionError("Only group elder or admin may add helpers")

        await self._require_active_group(group_id)

        user_stmt = select(User).where(User.id == user_id)
        user = (await self.session.execute(user_stmt)).scalar_one_or_none()
        if not user:
            raise LookupError("User not found")
        if user.role == RoleEnum.ADMIN.value:
            raise ValueError("Администратора нельзя назначить помощником группы")

        existing_stmt = select(GroupHelper).where(
            GroupHelper.group_id == group_id, GroupHelper.user_id == user_id
        )
        existing = (await self.session.execute(existing_stmt)).scalar_one_or_none()
        if existing:
            return existing

        helper_link = GroupHelper(group_id=group_id, user_id=user_id)
        self.session.add(helper_link)
        self.session.add(
            AuditLog(
                user_id=actor.id,
                event="HELPER_ADD",
                details=f"Added user {user_id} as helper to group {group_id}",
            )
        )
        await self.session.commit()
        return helper_link

    async def remove_group_helper(
        self, actor: User, group_id: uuid.UUID, user_id: uuid.UUID
    ) -> None:
        """Remove a helper from a group."""
        if actor.role != RoleEnum.ADMIN.value and (
            actor.role != RoleEnum.ELDER.value or actor.group_id != group_id
        ):
            raise PermissionError("Only group elder or admin may remove helpers")

        stmt = select(GroupHelper).where(
            GroupHelper.group_id == group_id, GroupHelper.user_id == user_id
        )
        helper_link = (await self.session.execute(stmt)).scalar_one_or_none()
        if helper_link:
            await self.session.delete(helper_link)
            self.session.add(
                AuditLog(
                    user_id=actor.id,
                    event="HELPER_REMOVE",
                    details=f"Removed user {user_id} from group {group_id} helpers",
                )
            )
            await self.session.commit()

    async def list_group_helpers(self, actor: User, group_id: uuid.UUID) -> list[User]:
        """List all helpers for a group (native + cross-group helpers)."""
        is_group_member = actor.group_id == group_id
        if actor.role != RoleEnum.ADMIN.value and not is_group_member:
            raise PermissionError("Нет доступа к составу чужой группы")

        await self._require_active_group(group_id)

        members_stmt = select(User).where(
            User.group_id == group_id, User.role == RoleEnum.HELPER.value
        )
        members = list((await self.session.execute(members_stmt)).scalars().all())

        links_stmt = select(GroupHelper).where(GroupHelper.group_id == group_id)
        links = list((await self.session.execute(links_stmt)).scalars().all())
        link_user_ids = [
            lnk.user_id for lnk in links if lnk.user_id not in {m.id for m in members}
        ]

        if link_user_ids:
            extra_users_stmt = select(User).where(User.id.in_(link_user_ids))
            extra_users = list(
                (await self.session.execute(extra_users_stmt)).scalars().all()
            )
            members.extend(extra_users)

        return members

    async def list_user_helper_groups(self, user: User) -> list[Group]:
        """List groups where user is linked as a helper."""
        stmt = (
            select(Group)
            .join(GroupHelper, GroupHelper.group_id == Group.id)
            .where(GroupHelper.user_id == user.id)
            .order_by(Group.name.asc())
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def is_elder_for_group(self, user: User, group_id: uuid.UUID) -> bool:
        """Check if user has elder rights for group (primary elder or linked)."""
        if user.role == RoleEnum.ADMIN.value:
            return True
        if user.role == RoleEnum.ELDER.value and user.group_id == group_id:
            return True
        stmt = select(GroupElder).where(
            GroupElder.group_id == group_id, GroupElder.user_id == user.id
        )
        return (await self.session.execute(stmt)).scalar_one_or_none() is not None

    async def add_group_elder(
        self, actor: User, group_id: uuid.UUID, user_id: uuid.UUID
    ) -> GroupElder:
        """Assign a user to be an elder for a specific group."""
        if actor.role != RoleEnum.ADMIN.value:
            raise PermissionError("Only admin may assign group elders")

        await self._require_active_group(group_id)

        user_stmt = select(User).where(User.id == user_id)
        user = (await self.session.execute(user_stmt)).scalar_one_or_none()
        if not user:
            raise LookupError("User not found")

        existing_stmt = select(GroupElder).where(
            GroupElder.group_id == group_id, GroupElder.user_id == user_id
        )
        existing = (await self.session.execute(existing_stmt)).scalar_one_or_none()
        if existing:
            return existing

        elder_link = GroupElder(group_id=group_id, user_id=user_id)
        self.session.add(elder_link)
        self.session.add(
            AuditLog(
                user_id=actor.id,
                event="ELDER_ADD",
                details=f"Added user {user_id} as elder to group {group_id}",
            )
        )
        await self.session.commit()
        return elder_link

    async def remove_group_elder(
        self, actor: User, group_id: uuid.UUID, user_id: uuid.UUID
    ) -> None:
        """Remove an elder link from a group."""
        if actor.role != RoleEnum.ADMIN.value:
            raise PermissionError("Only admin may remove group elders")

        stmt = select(GroupElder).where(
            GroupElder.group_id == group_id, GroupElder.user_id == user_id
        )
        elder_link = (await self.session.execute(stmt)).scalar_one_or_none()
        if elder_link:
            await self.session.delete(elder_link)
            self.session.add(
                AuditLog(
                    user_id=actor.id,
                    event="ELDER_REMOVE",
                    details=f"Removed user {user_id} from group {group_id} elders",
                )
            )
            await self.session.commit()

    async def list_group_elders(self, actor: User, group_id: uuid.UUID) -> list[User]:
        """List all elders for a group (native + linked elders)."""
        is_group_member = actor.group_id == group_id
        if actor.role != RoleEnum.ADMIN.value and not is_group_member:
            raise PermissionError("Нет доступа к составу чужой группы")

        await self._require_active_group(group_id)

        members_stmt = select(User).where(
            User.group_id == group_id, User.role == RoleEnum.ELDER.value
        )
        members = list((await self.session.execute(members_stmt)).scalars().all())

        links_stmt = select(GroupElder).where(GroupElder.group_id == group_id)
        links = list((await self.session.execute(links_stmt)).scalars().all())
        link_user_ids = [
            lnk.user_id for lnk in links if lnk.user_id not in {m.id for m in members}
        ]

        if link_user_ids:
            extra_users_stmt = select(User).where(User.id.in_(link_user_ids))
            extra_users = list(
                (await self.session.execute(extra_users_stmt)).scalars().all()
            )
            members.extend(extra_users)

        return members

    async def is_privileged_for_group(self, user: User, group_id: uuid.UUID) -> bool:
        """Check if user has elder, helper or admin privileges for group."""
        if user.role == RoleEnum.ADMIN.value:
            return True
        if (
            user.role in (RoleEnum.ELDER.value, RoleEnum.HELPER.value)
            and user.group_id == group_id
        ):
            return True
        elder_stmt = select(GroupElder).where(
            GroupElder.group_id == group_id, GroupElder.user_id == user.id
        )
        if (await self.session.execute(elder_stmt)).scalar_one_or_none() is not None:
            return True
        helper_stmt = select(GroupHelper).where(
            GroupHelper.group_id == group_id, GroupHelper.user_id == user.id
        )
        res = await self.session.execute(helper_stmt)
        return res.scalar_one_or_none() is not None

    async def get_group(self, actor: User, group_id: uuid.UUID) -> Group:
        """Retrieve group details."""
        group = await self._require_active_group(group_id)
        if (
            actor.role != RoleEnum.ADMIN.value
            and actor.group_id != group_id
            and not await self.is_privileged_for_group(actor, group_id)
        ):
            raise PermissionError("Access denied to group details")
        return group

    async def update_group_settings(
        self,
        actor: User,
        group_id: uuid.UUID,
        require_homework_moderation: bool,
    ) -> Group:
        """Update group settings such as homework moderation requirement."""
        group = await self._require_active_group(group_id)
        if not await self.is_privileged_for_group(actor, group_id):
            raise PermissionError(
                "Only group elder, helper or admin may update group settings"
            )

        group.require_homework_moderation = require_homework_moderation
        self.session.add(
            AuditLog(
                user_id=actor.id,
                event="GROUP_SETTINGS_UPDATE",
                details={
                    "group_id": str(group_id),
                    "require_homework_moderation": require_homework_moderation,
                },
            )
        )
        await self.session.commit()
        return group
