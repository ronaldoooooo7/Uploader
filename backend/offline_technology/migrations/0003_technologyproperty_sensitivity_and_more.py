from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('offline_technology', '0002_normalize_properties'),
    ]

    operations = [
        migrations.AddField(
            model_name='technologyproperty',
            name='sensitivity',
            field=models.CharField(choices=[('low', 'Low'), ('medium', 'Medium'), ('high', 'High')], default='medium', max_length=6),
        ),
        migrations.AddConstraint(
            model_name='technologyproperty',
            constraint=models.CheckConstraint(condition=models.Q(('sensitivity__in', ['low', 'medium', 'high'])), name='offline_technology_valid_sensitivity'),
        ),
    ]
