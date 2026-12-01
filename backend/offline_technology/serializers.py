from django.db import models
from rest_framework import serializers

def normalize_value(value):
    return value.strip().casefold().lower()


class CatalogSensitivity(models.TextChoices):
    UNASSIGN = "unassign", "Unassigned"
    LOW = "low", "Low"
    MEDIUM = "medium", "Medium"
    HIGH = "high", "High"


class NormalizedField(serializers.CharField):
    def to_internal_value(self, data):
        return normalize_value(super().to_internal_value(data))


class SensitivityField(serializers.ChoiceField):
    def to_internal_value(self, data):
        return super().to_internal_value(normalize_value(data) if isinstance(data, str) else data)


class TechnologyPropertySerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    pattern = NormalizedField(max_length=500)
    technology = NormalizedField(max_length=100)
    sensitivity = SensitivityField(
        choices=CatalogSensitivity.choices, required=False,
        help_text="Defaults to medium when creating a property.",
    )


class SuggestionQuerySerializer(serializers.Serializer):
    field = serializers.ChoiceField(choices=("pattern", "technology"))
    q = NormalizedField(max_length=512, allow_blank=True, default="")


class SuggestionResultSerializer(serializers.Serializer):
    suggestions = serializers.ListField(child=serializers.CharField())


class CsvUploadSerializer(serializers.Serializer):
    file = serializers.FileField(allow_empty_file=True)


class CsvResultSerializer(serializers.Serializer):
    total = serializers.IntegerField()
    inserted = serializers.IntegerField()
    duplicates = serializers.IntegerField()
