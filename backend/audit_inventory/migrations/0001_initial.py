import django.db.models.deletion
import django.db.models.expressions
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='Subdomain',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('hostname', models.CharField(max_length=253, unique=True)),
            ],
        ),
        migrations.CreateModel(
            name='Target',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('domain', models.CharField(max_length=253, unique=True)),
                ('enriched', models.BooleanField(default=False)),
                ('business', models.CharField(blank=True, max_length=128)),
                ('company', models.CharField(blank=True, max_length=255)),
                ('nationality', models.CharField(blank=True, max_length=64)),
                ('language', models.CharField(blank=True, max_length=64)),
                ('technologies_by_category', models.JSONField(default=dict)),
            ],
        ),
        migrations.CreateModel(
            name='LoginPage',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('url', models.URLField(max_length=2048, unique=True)),
                ('sensitivity', models.CharField(choices=[('low', 'Low'), ('medium', 'Medium'), ('high', 'High')], default='medium', max_length=6)),
                ('subdomain', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='login_pages', to='audit_inventory.subdomain')),
            ],
        ),
        migrations.AddField(
            model_name='subdomain',
            name='target',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='subdomains', to='audit_inventory.target'),
        ),
        migrations.CreateModel(
            name='AuditOutcome',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('reference', models.CharField(max_length=64, unique=True)),
                ('stage', models.CharField(choices=[('queued', 'Queued'), ('running', 'Running'), ('done', 'Done')], max_length=8)),
                ('priority', models.PositiveSmallIntegerField(default=5)),
                ('total', models.PositiveIntegerField(default=0)),
                ('valid', models.PositiveIntegerField(default=0)),
                ('invalid', models.PositiveIntegerField(default=0)),
                ('created_at', models.DateTimeField()),
                ('started_at', models.DateTimeField(blank=True, null=True)),
                ('ended_at', models.DateTimeField(blank=True, null=True)),
                ('login_page', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='outcomes', to='audit_inventory.loginpage')),
            ],
            options={
                'constraints': [models.CheckConstraint(condition=models.Q(('total__gte', django.db.models.expressions.CombinedExpression(models.F('valid'), '+', models.F('invalid')))), name='audit_checked_within_total')],
            },
        ),
    ]
