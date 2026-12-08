"""Create the demo students for the class demo: four ODU students at clearly
different readiness levels, plus Taylor, a fresh account with no profile
yet, so the demo can show a student entering their data from scratch.

    uv run manage.py migrate              # also loads the BLS job data
    uv run manage.py seed_demo_students --password <something memorable>

Safe to rerun, and rerunning is how you reset between rehearsals: each demo
account is matched by email and put back exactly as defined below. That
includes undoing a conversion to alumni (role, graduated flag, alumni
profile and survey response), deleting Taylor's profile so setup starts
empty again, and clearing their event chat questions and cached event pick.

Every account gets a verified email so it can log in straight away, and an
active subscription so the Events page (a paid feature) opens. Prints
each student's login and readiness score. Refuses to run with DEBUG off
(i.e. production) unless --allow-production is passed, since it creates
accounts with a known password.
"""

import secrets
from datetime import UTC, date, datetime

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts import roles
from accounts.models import AlumniProfile, Certificate, Role, Skill, StudentProfile, TakenClass
from benchmarks.config import ODU_COURSES, get_config
from benchmarks.job_benchmark import get_job
from benchmarks.scoring import score_student
from billing.models import Subscription
from intelligence.models import EventChat
from surveys.models import AlumniSurveyResponse

User = get_user_model()

# Every job has its own benchmark, but the demo centers on one role with
# strong data (51 intern/entry postings), one school and one location - the
# combination with a scoring config (config.py), so courses and certificates
# count too. Change DEMO_ROLE to demo a different job - any SOC code from
# /api/benchmark/roles/.
DEMO_ROLE = '15-1252'  # Software Developers
DEMO_MAJOR = 'Computer Science'
DEMO_UNI = 'Old Dominion University'
DEMO_LOCATION = 'Norfolk, VA'
# The Events page needs an active subscription (billing/permissions.py), so
# every demo student gets one. It's only our local row - no Stripe customer
# or charge behind it, and the Stripe webhook never touches it.
DEMO_SUBSCRIPTION_END = datetime(2027, 5, 31, tzinfo=UTC)

COURSE_NAMES = dict(ODU_COURSES)
CERT_ISSUERS = {
    'AWS Certified Cloud Practitioner': 'Amazon Web Services',
    'CompTIA Network+': 'CompTIA',
    'CompTIA Security+': 'CompTIA',
    'Microsoft Certified: Azure Fundamentals': 'Microsoft',
    'Oracle Certified Associate, Java SE Programmer': 'Oracle',
}

# One student per readiness band on the dashboard (Career ready, Building
# momentum, Getting started, Just beginning). Skill names are exact O*NET
# names, as the skill picker saves them; levels are the three the picker
# offers (beginner = Learning, intermediate = Practicing, expert = Project
# ready). Courses are ODU course codes from config.py, as (code, semester,
# year); semesters are the TakenClass choices.
DEMO_STUDENTS = [
    {
        # Graduating senior with internship experience - Career ready, but still
        # missing two courses, so Feedback has next steps even for him.
        'email': 'demo.alex@example.com',
        'first_name': 'Alex',
        'last_name': 'Rivera',
        'student_id': 'DEMO0001',
        'skills': {
            'Programming': 'expert',
            'Python': 'expert',
            'Oracle Java': 'expert',
            'Git': 'expert',
            'GitHub': 'expert',
            'Structured query language SQL': 'expert',
            'PostgreSQL': 'intermediate',
            'RESTful API': 'intermediate',
            'React': 'intermediate',
            'Amazon Web Services AWS software': 'intermediate',
            'Docker': 'intermediate',
            'Linux': 'expert',
            'Critical Thinking': 'expert',
        },
        'courses': [
            ('CS 151', 'fall', 2023),
            ('CS 170', 'fall', 2023),
            ('CS 251', 'spring', 2024),
            ('CS 252', 'spring', 2024),
            ('CS 381', 'spring', 2024),
            ('CS 330', 'fall', 2024),
            ('CS 361', 'fall', 2024),
            ('CS 350', 'spring', 2025),
            ('CS 410', 'spring', 2026),
            ('CS 411W', 'fall', 2026),
        ],
        'certificates': [('AWS Certified Cloud Practitioner', date(2026, 6, 14))],
    },
    {
        # Junior - most core courses done, practicing the main tools.
        'email': 'demo.priya@example.com',
        'first_name': 'Priya',
        'last_name': 'Shah',
        'student_id': 'DEMO0002',
        'skills': {
            'Programming': 'expert',
            'Python': 'expert',
            'Oracle Java': 'intermediate',
            'Git': 'intermediate',
            'GitHub': 'intermediate',
            'Structured query language SQL': 'intermediate',
            'RESTful API': 'beginner',
            'React': 'beginner',
            'Linux': 'intermediate',
            'Critical Thinking': 'intermediate',
        },
        'courses': [
            ('CS 151', 'fall', 2024),
            ('CS 170', 'fall', 2024),
            ('CS 251', 'spring', 2025),
            ('CS 252', 'spring', 2025),
            ('CS 381', 'spring', 2025),
            ('CS 330', 'fall', 2025),
            ('CS 361', 'fall', 2025),
            ('CS 350', 'spring', 2026),
            ('CS 450', 'fall', 2026),
        ],
        'certificates': [],
    },
    {
        # Strong in data and stats, light on software tooling - targets
        # Software Developers (Getting started), but best-fit jobs ranks
        # Data Scientists first. Skills outside the config's groups (pandas,
        # Mathematics, ...) are saved but don't count toward the score.
        'email': 'demo.jordan@example.com',
        'first_name': 'Jordan',
        'last_name': 'Kim',
        'student_id': 'DEMO0004',
        'skills': {
            'Python': 'expert',
            'Structured query language SQL': 'expert',
            'Git': 'beginner',
            'Critical Thinking': 'intermediate',
            'Mathematics': 'advanced',
            'pandas': 'intermediate',
            'Scikit-learn': 'intermediate',
            'Tableau': 'beginner',
            'R': 'beginner',
        },
        'courses': [
            ('CS 151', 'fall', 2024),
            ('CS 170', 'fall', 2024),
            ('CS 251', 'spring', 2025),
            ('CS 381', 'spring', 2025),
            ('CS 361', 'fall', 2025),
            ('CS 450', 'spring', 2026),
        ],
        'certificates': [],
    },
    {
        # First semester - just getting started.
        'email': 'demo.marcus@example.com',
        'first_name': 'Marcus',
        'last_name': 'Lee',
        'student_id': 'DEMO0003',
        'skills': {
            'Programming': 'beginner',
            'Python': 'beginner',
            'Critical Thinking': 'beginner',
            # Not in any skill group - shows that skills outside the
            # benchmark don't count toward the score.
            'Microsoft Excel': 'intermediate',
        },
        'courses': [('CS 151', 'fall', 2026)],
        'certificates': [],
    },
]

# The demo's main character: an account with no profile, so logging in goes
# straight to profile setup and the presenter enters everything live. The
# demo script (Act 1) has what to type.
STORY_STUDENT = {
    'email': 'demo.taylor@example.com',
    'first_name': 'Taylor',
    'last_name': 'Brooks',
}


class DemoDataError(Exception):
    """The database isn't ready for the demo students (no job data)."""


def seed_students(password):
    """Create or reset every demo student with this password, in one
    transaction. Returns [(email, readiness score), ...] for the four set-up
    students and the story student's email. Shared by the command and the
    admin dashboard's Reset demo data button (accounts.views)."""
    job = get_job(DEMO_ROLE)
    if job is None:
        raise DemoDataError(f'No job with SOC code {DEMO_ROLE} - run migrate first.')
    student_role = Role.objects.get(role_name=roles.STUDENT)

    with transaction.atomic():
        results = [
            create_student(student, job, password, student_role) for student in DEMO_STUDENTS
        ]
        taylor = reset_user(STORY_STUDENT, password, student_role)
        StudentProfile.objects.filter(user=taylor).delete()
    return results, taylor.email


def reset_user(data, password, role):
    """The account itself, back to a verified, active student, with
    anything a rehearsal left behind removed."""
    user, _ = User.objects.get_or_create(email=data['email'])
    user.first_name = data['first_name']
    user.last_name = data['last_name']
    user.role = role
    user.email_verified = True
    user.is_active = True
    user.set_password(password)
    user.save()

    # Undo a conversion to alumni, if a rehearsal did one.
    AlumniSurveyResponse.objects.filter(user=user).delete()
    AlumniProfile.objects.filter(user=user).delete()
    Subscription.objects.update_or_create(
        user=user,
        defaults={
            'status': 'active',
            'current_period_end': DEMO_SUBSCRIPTION_END,
            'cancel_at_period_end': False,
        },
    )
    # Give back the event chat questions (3 per event) and drop today's
    # cached event pick, which was made for the old profile.
    EventChat.objects.filter(user=user).delete()
    cache.delete(f'event-recommendation:{user.pk}:{date.today()}')
    return user


def create_student(data, job, password, role):
    user = reset_user(data, password, role)

    profile, _ = StudentProfile.objects.update_or_create(
        user=user,
        defaults={
            'student_id': data['student_id'],
            'major': DEMO_MAJOR,
            'uni': DEMO_UNI,
            'location': DEMO_LOCATION,
            'target_job': job,
            'graduated': False,
        },
    )

    profile.skills.all().delete()
    Skill.objects.bulk_create(
        Skill(student=profile, name=name, proficiency_level=level)
        for name, level in data['skills'].items()
    )

    profile.taken_classes.all().delete()
    for code, semester, year in data['courses']:
        TakenClass.objects.create(
            student=profile,
            course_code=code,
            course_name=COURSE_NAMES[code],
            semester=semester,
            year=year,
            credits=3,
        )

    profile.certificates.all().delete()
    for name, earned in data['certificates']:
        Certificate.objects.create(
            student=profile,
            name=name,
            issuing_organization=CERT_ISSUERS[name],
            date_earned=earned,
        )

    # Scored the way the dashboard scores it (with the ODU config), so
    # the saved score matches what the student sees.
    score = score_student(profile, job, config=get_config(profile, job))['overall_readiness_score']
    profile.readiness_score = score
    profile.save(update_fields=['readiness_score', 'updated_at'])
    return user.email, score


class Command(BaseCommand):
    help = 'Create or reset the demo students (dev/demo use only).'

    def add_arguments(self, parser):
        parser.add_argument(
            '--password',
            help='Password for every demo account. Default: a random one, printed at the end.',
        )
        parser.add_argument(
            '--allow-production',
            action='store_true',
            help='Run even with DEBUG off. Creates real, loginable accounts.',
        )

    def handle(self, *args, **options):
        if not settings.DEBUG and not options['allow_production']:
            raise CommandError(
                'DEBUG is off - this looks like production. Pass --allow-production '
                'if you really want demo accounts here.'
            )

        password = options['password'] or secrets.token_urlsafe(12)
        try:
            results, taylor_email = seed_students(password)
        except DemoDataError as error:
            raise CommandError(str(error)) from error

        self.stdout.write(self.style.SUCCESS(f'{len(results) + 1} demo students ready.'))
        for email, score in results:
            self.stdout.write(f'  {email:<26} readiness {score:>6.2f}')
        self.stdout.write(f'  {taylor_email:<26} no profile yet (goes to setup)')
        if not options['password']:
            self.stdout.write(f'Password for all of them: {password}')
