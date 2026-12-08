"""Create demo alumni with Alumni Survey responses, so the admin dashboard's
Survey results tab has something to show in the class demo.

    uv run manage.py migrate
    uv run manage.py seed_demo_alumni

Twelve ODU alumni, each with a graduated student profile, an alumni profile
and one survey response. Helpfulness averages 4.0 and preparedness 3.5.
IT services has two responses on purpose: when the demo's story student
(Taylor) submits as an IT services hire, that industry reaches the
three-response minimum and its averages appear live.

The accounts get unusable passwords - they're data, not logins. Safe to
rerun: accounts are matched by email and their answers reset to the ones
below. Refuses to run with DEBUG off unless --allow-production is passed.
"""

from datetime import date, datetime, time
from types import SimpleNamespace

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts import roles
from accounts.models import AlumniProfile, Role, StudentProfile
from benchmarks.catalog import skill_catalog
from intelligence.models import Job
from surveys.models import AlumniSurveyResponse
from surveys.serializers import AlumniSurveyResponseSerializer

User = get_user_model()

DEMO_ROLE = '15-1252'  # Software Developers
DEMO_UNI = 'Old Dominion University'
DEMO_MAJOR = 'Computer Science'

# top_skills are skill catalog names (/api/benchmark/skills/), shown with
# their labels on the dashboard.
DEMO_ALUMNI = [
    {
        'first_name': 'Maya',
        'last_name': 'Thompson',
        'location': 'Norfolk, VA',
        'graduated': date(2025, 5, 10),
        'submitted': date(2026, 6, 3),
        'current_job_title': 'Software Engineer I',
        'industry': 'software',
        'top_skills': ['Python', 'Git', 'Structured query language SQL', 'Docker'],
        'preparedness_rating': 4,
        'platform_helpfulness_rating': 5,
        'suggested_skills': ['System design', 'Code reviews'],
        'platform_feedback': (
            'The skill breakdown showed me Docker was my weak spot. I picked it up '
            'over the summer and it came up in two interviews.'
        ),
    },
    {
        'first_name': 'Ethan',
        'last_name': 'Shaw',
        'location': 'Virginia Beach, VA',
        'graduated': date(2025, 12, 13),
        'submitted': date(2026, 6, 19),
        'current_job_title': 'Associate Software Developer',
        'industry': 'software',
        'top_skills': ['Oracle Java', 'Spring Boot', 'Git'],
        'preparedness_rating': 3,
        'platform_helpfulness_rating': 4,
        'suggested_skills': ['Unit testing', 'Spring Boot'],
        'platform_feedback': (
            'Helpful for knowing which courses mattered. Would like more on '
            'testing since my team writes a lot of it.'
        ),
    },
    {
        'first_name': 'Sofia',
        'last_name': 'Martinez',
        'location': 'Chesapeake, VA',
        'graduated': date(2026, 5, 9),
        'submitted': date(2026, 7, 8),
        'current_job_title': 'Junior Full Stack Developer',
        'industry': 'software',
        'top_skills': ['JavaScript', 'React', 'Node.js', 'PostgreSQL'],
        'preparedness_rating': 4,
        'platform_helpfulness_rating': 4,
        'suggested_skills': ['TypeScript', 'CI/CD pipelines'],
        'platform_feedback': (
            'The local events page got me to a meetup where I met my current manager.'
        ),
    },
    {
        'first_name': 'Daniel',
        'last_name': 'Okafor',
        'location': 'Norfolk, VA',
        'graduated': date(2026, 5, 9),
        'submitted': date(2026, 7, 21),
        'current_job_title': 'Software Developer',
        'industry': 'software',
        'top_skills': ['C#', 'Microsoft Azure software', 'Structured query language SQL'],
        'preparedness_rating': 5,
        'platform_helpfulness_rating': 5,
        'suggested_skills': ['Azure DevOps', 'Agile / Scrum'],
        'platform_feedback': (
            'Seeing my score move as I finished courses kept me motivated senior year.'
        ),
    },
    {
        'first_name': 'Hannah',
        'last_name': 'Nguyen',
        'location': 'Hampton, VA',
        'graduated': date(2025, 12, 13),
        'submitted': date(2026, 8, 4),
        'current_job_title': 'Systems Administrator',
        'industry': 'it_services',
        'top_skills': ['Linux', 'Git', 'Python'],
        'preparedness_rating': 3,
        'platform_helpfulness_rating': 3,
        'suggested_skills': ['Networking fundamentals', 'PowerShell'],
        'platform_feedback': (
            'Good for developer roles, less so for IT. I would add a sysadmin target role.'
        ),
    },
    {
        'first_name': 'Chris',
        'last_name': 'Patel',
        'location': 'Newport News, VA',
        'graduated': date(2026, 5, 9),
        'submitted': date(2026, 8, 17),
        'current_job_title': 'Cloud Support Associate',
        'industry': 'it_services',
        'top_skills': ['Amazon Web Services AWS software', 'Linux', 'Python'],
        'preparedness_rating': 4,
        'platform_helpfulness_rating': 4,
        'suggested_skills': ['Terraform', 'Kubernetes'],
        'platform_feedback': (
            'The certificate bonus is what pushed me to get AWS Cloud Practitioner '
            'before graduating.'
        ),
    },
    {
        'first_name': 'Olivia',
        'last_name': 'Reed',
        'location': 'Norfolk, VA',
        'graduated': date(2026, 8, 8),
        'submitted': date(2026, 9, 2),
        'current_job_title': 'Network Support Technician',
        'industry': 'telecom',
        'top_skills': ['Critical Thinking', 'Linux'],
        'preparedness_rating': 3,
        'platform_helpfulness_rating': 4,
        'suggested_skills': ['Active Directory', 'Customer communication'],
        'platform_feedback': 'Clear and easy to use. Wish I had started using it sooner.',
    },
    {
        'first_name': 'Andre',
        'last_name': 'Bell',
        'location': 'Virginia Beach, VA',
        'graduated': date(2025, 5, 10),
        'submitted': date(2026, 9, 15),
        'current_job_title': 'Software Engineer',
        'industry': 'government',
        'top_skills': ['Oracle Java', 'Linux', 'Git', 'Structured query language SQL'],
        'preparedness_rating': 4,
        'platform_helpfulness_rating': 5,
        'suggested_skills': ['Security+ prep', 'Clearance process basics'],
        'platform_feedback': (
            'Most jobs around here are defense contractors. Tips on the clearance '
            'process would help a lot of students.'
        ),
    },
    {
        'first_name': 'Grace',
        'last_name': 'Kim',
        'location': 'Suffolk, VA',
        'graduated': date(2026, 5, 9),
        'submitted': date(2026, 10, 6),
        'current_job_title': 'Junior Systems Engineer',
        'industry': 'government',
        'top_skills': ['Python', 'Linux', 'C++'],
        'preparedness_rating': 3,
        'platform_helpfulness_rating': 4,
        'suggested_skills': ['Requirements writing', 'MATLAB'],
        'platform_feedback': 'Useful for finding gaps. More events in Suffolk would be nice.',
    },
    {
        'first_name': 'Jamal',
        'last_name': 'Carter',
        'location': 'Norfolk, VA',
        'graduated': date(2025, 12, 13),
        'submitted': date(2026, 10, 22),
        'current_job_title': 'Data Analyst',
        'industry': 'finance',
        'top_skills': ['Structured query language SQL', 'Python', 'Tableau'],
        'preparedness_rating': 2,
        'platform_helpfulness_rating': 3,
        'suggested_skills': ['Excel modeling', 'Statistics'],
        'platform_feedback': (
            'It is focused on software developer roles. A data analyst track would '
            'have fit me better.'
        ),
    },
    {
        'first_name': 'Emily',
        'last_name': 'Foster',
        'location': 'Norfolk, VA',
        'graduated': date(2026, 5, 9),
        'submitted': date(2026, 11, 5),
        'current_job_title': 'Application Developer',
        'industry': 'healthcare',
        'top_skills': ['C#', 'Structured query language SQL', 'JavaScript'],
        'preparedness_rating': 4,
        'platform_helpfulness_rating': 4,
        'suggested_skills': ['HIPAA basics', 'REST API design'],
        'platform_feedback': 'The next steps list made it obvious what to do each semester.',
    },
    {
        'first_name': 'Tyler',
        'last_name': 'Wright',
        'location': 'Williamsburg, VA',
        'graduated': date(2026, 8, 8),
        'submitted': date(2026, 11, 18),
        'current_job_title': 'Technology Analyst',
        'industry': 'consulting',
        'top_skills': ['Python', 'Amazon Web Services AWS software'],
        'preparedness_rating': 3,
        'platform_helpfulness_rating': 3,
        'suggested_skills': ['Presentation skills', 'Client communication'],
        'platform_feedback': (
            'Decent overview, but consulting interviews were more about soft skills '
            'than anything the score measured.'
        ),
    },
]


def demo_email(data):
    return f'demo.alum.{data["first_name"].lower()}.{data["last_name"].lower()}@example.com'


class DemoDataError(Exception):
    """The database isn't ready for the demo alumni, or the data above is
    invalid."""


def seed_alumni():
    """Create or reset every demo alum and their survey response, in one
    transaction. Returns (count, average helpfulness, average preparedness).
    Shared by the command and the admin dashboard's Reset demo data button
    (accounts.views)."""
    job = Job.objects.filter(soc_code=DEMO_ROLE).first()
    if job is None or not skill_catalog():
        raise DemoDataError('No job data - run migrate first.')

    alumni_role = Role.objects.get(role_name=roles.ALUMNI)
    with transaction.atomic():
        for index, data in enumerate(DEMO_ALUMNI, start=1):
            create_alum(index, data, job, alumni_role)

    count = len(DEMO_ALUMNI)
    helpfulness = sum(a['platform_helpfulness_rating'] for a in DEMO_ALUMNI) / count
    preparedness = sum(a['preparedness_rating'] for a in DEMO_ALUMNI) / count
    return count, helpfulness, preparedness


def create_alum(index, data, job, role):
    user, _ = User.objects.get_or_create(email=demo_email(data))
    user.first_name = data['first_name']
    user.last_name = data['last_name']
    user.role = role
    user.email_verified = True
    user.is_active = True
    user.set_unusable_password()
    user.save()

    # The same records a real conversion leaves behind: the student
    # profile stays (graduated), plus an alumni profile with the date.
    StudentProfile.objects.update_or_create(
        user=user,
        defaults={
            'student_id': f'DEMOA{index:03d}',
            'major': DEMO_MAJOR,
            'uni': DEMO_UNI,
            'location': data['location'],
            'target_job': job,
            'graduated': True,
        },
    )
    AlumniProfile.objects.update_or_create(
        user=user, defaults={'graduation_date': data['graduated']}
    )

    # Validated like a real submission, so a typo in the data above
    # (an unknown skill, a duplicate) fails here instead of reaching the
    # dashboard.
    AlumniSurveyResponse.objects.filter(user=user).delete()
    answers = {
        key: data[key]
        for key in (
            'current_job_title',
            'industry',
            'top_skills',
            'preparedness_rating',
            'platform_helpfulness_rating',
            'suggested_skills',
            'platform_feedback',
        )
    }
    # The serializer takes `user` from the request, as in the real view.
    serializer = AlumniSurveyResponseSerializer(
        data=answers, context={'request': SimpleNamespace(user=user)}
    )
    if not serializer.is_valid():
        raise DemoDataError(f'{user.email}: {serializer.errors}')
    response = serializer.save()

    # submitted_at is auto_now_add; spread the dates out so the feedback
    # list doesn't show every response on the day the seed ran.
    submitted = timezone.make_aware(datetime.combine(data['submitted'], time(14, 0)))
    AlumniSurveyResponse.objects.filter(pk=response.pk).update(submitted_at=submitted)


class Command(BaseCommand):
    help = 'Create or reset demo alumni with survey responses (dev/demo use only).'

    def add_arguments(self, parser):
        parser.add_argument(
            '--allow-production',
            action='store_true',
            help='Run even with DEBUG off. Adds demo alumni and survey responses.',
        )

    def handle(self, *args, **options):
        if not settings.DEBUG and not options['allow_production']:
            raise CommandError(
                'DEBUG is off - this looks like production. Pass --allow-production '
                'if you really want demo alumni here.'
            )
        try:
            count, helpfulness, preparedness = seed_alumni()
        except DemoDataError as error:
            raise CommandError(str(error)) from error

        self.stdout.write(
            self.style.SUCCESS(
                f'{count} demo alumni ready (helpfulness {helpfulness:.2f}, '
                f'preparedness {preparedness:.2f}).'
            )
        )
