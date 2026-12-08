"""Clears a student's cached event recommendation when what it was built from
changes - their skills, or their profile (target job, location)."""

import uuid

from django.core.cache import cache
from django.db.models.signals import post_delete, post_save


def recommendation_cache_key(user_id, day):
    """The student's recommendation for `day`. The key carries a version that
    forget_recommendation() replaces, so the old entry is simply never read."""
    version = cache.get(f'event-recommendation-version:{user_id}', '0')
    return f'event-recommendation:{user_id}:{day}:{version}'


def forget_recommendation(sender, instance, **kwargs):
    user_id = getattr(instance, 'user_id', None)
    if user_id is None:  # a Skill: its student holds the user
        user_id = instance.student.user_id
    cache.set(f'event-recommendation-version:{user_id}', uuid.uuid4().hex, timeout=None)


def connect():
    from accounts.models import Skill, StudentProfile

    for model in (Skill, StudentProfile):
        post_save.connect(forget_recommendation, sender=model, dispatch_uid=f'rec-{model.__name__}')
        post_delete.connect(
            forget_recommendation, sender=model, dispatch_uid=f'rec-del-{model.__name__}'
        )
