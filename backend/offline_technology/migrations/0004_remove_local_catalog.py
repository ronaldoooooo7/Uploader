from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("offline_technology", "0003_technologyproperty_sensitivity_and_more"),
    ]

    operations = [migrations.DeleteModel(name="TechnologyProperty")]
