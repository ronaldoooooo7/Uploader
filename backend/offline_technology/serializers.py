from rest_framework import serializers

from .models import Sensitivity, TechnologyProperty, normalize_value


class NormalizedField(serializers.CharField):
    def to_internal_value(self, data):
        return normalize_value(super().to_internal_value(data))


class SensitivityField(serializers.ChoiceField):
    def to_internal_value(self, data):
        return super().to_internal_value(normalize_value(data) if isinstance(data, str) else data)


class TechnologyPropertySerializer(serializers.ModelSerializer):
    pattern = NormalizedField(max_length=TechnologyProperty._meta.get_field("pattern").max_length)
    technology = NormalizedField(max_length=TechnologyProperty._meta.get_field("technology").max_length)
    sensitivity = SensitivityField(
        choices=Sensitivity.choices, required=False, help_text="Defaults to medium when creating a property.",
    )

    class Meta:
        model = TechnologyProperty
        fields = ("id", "pattern", "technology", "sensitivity")
        validators = []  # Enforce uniqueness in PostgreSQL, including concurrent writes.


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
