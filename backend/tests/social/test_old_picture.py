"""A picture we drew never goes out with words that no longer say what it shows."""
from uuid import uuid4

import pytest

from social.contracts import PostDocument
from social.models import SocialMediaAsset
from social.validation import validate_document
from test_domain_support import ACTOR, account, db

SAYS = 'Nairobi City’s unpaid bills are KES 86.9 billion. Controller of Budget, 2025/26, p. 52.'
WORDS = 'Nairobi City has KES 86.9 billion in unpaid bills.\n\nSource: Controller of Budget, page 52.'


def picture(db, says=SAYS, name='auditgava-nairobi-bills-big.jpg'):
    row = SocialMediaAsset(id=uuid4(), storage_provider='fixture', bucket='fixture', storage_key=str(uuid4()), original_filename=name,
                           default_alt_text=says, mime_type='image/jpeg', byte_size=100, sha256='a' * 64, width=1080, height=1080, state='ready', created_by=ACTOR)
    db.add(row)
    db.commit()
    return row


def codes(db, words, row, **target):
    """What the check finds on each account. ``target`` changes the second account only."""
    first, second = account(db), account(db, 'instagram')
    document = {'master': {'text': words, 'link': 'https://www.auditgava.com/counties', 'media': [{'asset_id': str(row.id), 'alt_text': 'What the owner typed'}]},
                'targets': [{'account_id': str(first.id), 'format': 'image', 'overrides': {}}, {'account_id': str(second.id), 'format': 'image', 'overrides': target}]}
    result = validate_document(db, PostDocument.model_validate(document), {}, {'facebook', 'instagram'})
    return [[error.code for error in found.errors] for found in result.targets]


@pytest.mark.parametrize('words', [
    WORDS, 'Nairobi owes suppliers 86.9 billion shillings.', 'Nairobi City: KES 86.9bn in bills nobody has paid.',
])
def test_a_picture_that_still_matches_goes(db, words):
    assert codes(db, words, picture(db)) == [[], []]


@pytest.mark.parametrize('words', [
    WORDS.replace('86.9', '68.9'), WORDS.replace('86.9', '186.9'), WORDS.replace('billion', 'million'), WORDS.replace('Nairobi City', 'Mombasa'),
    'Nairobi City has unpaid bills.', '',
])
def test_a_changed_figure_never_goes_out_with_its_old_picture(db, words):
    assert codes(db, words, picture(db)) == [['PICTURE_OUT_OF_DATE']] * 2


def test_different_words_on_one_account_are_checked_by_themselves(db):
    changed = {'text': {'mode': 'replace', 'value': WORDS.replace('86.9', '12.1')}}
    assert codes(db, WORDS, picture(db), **changed) == [[], ['PICTURE_OUT_OF_DATE']]


@pytest.mark.parametrize('says,name', [('A half-built market in Narok, 3 years on.', 'market.jpg'), ('A half-built market in Narok, 3 years on.', 'auditgava-photo-big.jpg'), (None, 'market.jpg')])
def test_the_owners_own_picture_is_theirs_to_judge(db, says, name):
    assert codes(db, WORDS, picture(db, says, name)) == [[], []]


def test_the_picture_of_every_figure_matches_the_words_it_starts_with():
    from services import post_figures
    from social.validation import _still_shows
    held = [figure.public for figure in post_figures._from_files()]
    assert len(held) > 100
    assert [figure['key'] for figure in held if not _still_shows(figure['words'], figure['sentence'])] == []
