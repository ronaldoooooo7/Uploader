from rest_framework import generics, serializers
from rest_framework.permissions import IsAuthenticated

from .models import AuditOutcome, LoginPage, SampleCredentialReveal, Subdomain, Target


class LoginPageSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoginPage
        fields = ("id", "url", "sensitivity")


class SubdomainSerializer(serializers.ModelSerializer):
    login_pages = LoginPageSerializer(many=True, read_only=True)

    class Meta:
        model = Subdomain
        fields = ("id", "hostname", "login_pages")


class TargetSerializer(serializers.ModelSerializer):
    subdomains = SubdomainSerializer(many=True, read_only=True)

    class Meta:
        model = Target
        fields = ("id", "domain", "enriched", "business", "company", "nationality", "language",
                  "technologies_by_category", "subdomains")


class TargetList(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = TargetSerializer
    queryset = Target.objects.prefetch_related("subdomains__login_pages").order_by("domain")


class OutcomeSerializer(serializers.ModelSerializer):
    domain = serializers.CharField(source="login_page.subdomain.target.domain", read_only=True)
    checked = serializers.IntegerField(read_only=True)
    login_page = LoginPageSerializer(read_only=True)

    class Meta:
        model = AuditOutcome
        fields = ("id", "reference", "domain", "login_page", "stage", "priority", "total", "checked",
                  "valid", "invalid", "created_at", "started_at", "ended_at")


class OutcomeList(generics.ListAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = OutcomeSerializer
    queryset = AuditOutcome.objects.select_related("login_page__subdomain__target").order_by("-created_at", "pk")


class RevealSerializer(serializers.ModelSerializer):
    class Meta:
        model = SampleCredentialReveal
        fields = ("sample_id", "target", "login_page")


class RecordSampleReveal(generics.CreateAPIView):
    permission_classes = [IsAuthenticated]
    serializer_class = RevealSerializer

    def perform_create(self, serializer):
        serializer.save(actor=self.request.user, actor_name=self.request.user.get_username())
