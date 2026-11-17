from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("uploads", "0002_reader_fields_and_queue_index")]
    operations = [
        migrations.AddField(
            model_name="uploadedfile", name="cleanup_pending", field=models.BooleanField(default=False),
        ),
    ]
