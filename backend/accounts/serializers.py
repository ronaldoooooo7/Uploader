from django.contrib.auth import get_user_model, password_validation
from django.contrib.auth.models import update_last_login
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed, Throttled
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from .authentication import issue_refresh, validate_session
from .login import authenticate_with_lockout

User = get_user_model()


def validate_password(password, user):
    try:
        password_validation.validate_password(password, user)
    except DjangoValidationError as exc:
        raise serializers.ValidationError({"password": exc.messages}) from exc


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, write_only=True)
    password = serializers.CharField(max_length=4096, trim_whitespace=False, write_only=True)

    def validate(self, attrs):
        with transaction.atomic():
            user, wait = authenticate_with_lockout(self.context.get("request"), **attrs)
            if user is not None:
                refresh = issue_refresh(user)
                update_last_login(None, user)
                return {"access": str(refresh.access_token), "refresh": str(refresh)}
        if wait:
            raise Throttled(wait=wait)
        raise AuthenticationFailed("Invalid username or password.", code="no_active_account")


class RefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        try:
            token = RefreshToken(attrs["refresh"])
        except TokenError as exc:
            raise InvalidToken(str(exc)) from exc
        user = User.objects.filter(pk=token.get("user_id")).first()
        validate_session(user, token)
        access = str(token.access_token)
        token.set_jti()
        token.set_exp()
        token.set_iat()
        return {"access": access, "refresh": str(token)}


class TokenPairSerializer(serializers.Serializer):
    access = serializers.CharField()
    refresh = serializers.CharField()


class PasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=4096)
    password = serializers.CharField(write_only=True, trim_whitespace=False, max_length=4096)


class ProfileEmailSerializer(serializers.Serializer):
    email = serializers.EmailField(max_length=254, allow_blank=True)


class ManagedUserSerializer(serializers.ModelSerializer):
    force_password_change = serializers.SerializerMethodField()

    def get_force_password_change(self, user) -> bool:
        security = getattr(user, "accountsecurity", None)
        return bool(security and security.force_password_change)

    class Meta:
        model = User
        fields = (
            "id", "username", "email", "is_active", "is_superuser", "force_password_change",
            "date_joined", "last_login",
        )
        read_only_fields = fields


class CreateUserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("username", "email")
        extra_kwargs = {"username": {"required": False, "allow_blank": True}}


class UserStatusSerializer(serializers.Serializer):
    is_active = serializers.BooleanField()
