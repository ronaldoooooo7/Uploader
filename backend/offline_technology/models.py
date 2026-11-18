from django.db import models
from django.db.models.functions import Lower


def normalize_value(value):
    return value.strip().casefold().lower()


class TechnologyProperty(models.Model):
    pattern = models.CharField(max_length=512, db_index=True)
    technology = models.CharField(max_length=128, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("pattern", "technology"), name="unique_offline_technology_pair"),
            models.CheckConstraint(
                condition=models.Q(pattern=Lower("pattern"), technology=Lower("technology")),
                name="offline_technology_lowercase",
            ),
        ]
