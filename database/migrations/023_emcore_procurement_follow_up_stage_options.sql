-- Keep the existing ENUM order and append the three new stages after migration 018.
ALTER TABLE emcore_procurement_notices
    MODIFY COLUMN follow_up_stage ENUM(
        'registered',
        'analysis',
        'document_preparation',
        'awaiting_envelope_opening',
        'awaiting_price_meeting',
        'contract_awarded',
        'bid_rejected',
        'guarantee_returned'
    ) NULL DEFAULT NULL;
