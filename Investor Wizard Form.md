Investor Wizard Form
• When you are not aware of the approvals/ clearances/ Licenses/ permits
that may be required to start/ operationalize a business, you can go to
‘Investor Wizard’ Menu.
• It comprises of a set of questions, and base on the responses, the list of
services would be suggested, which may be required for the specific
investment. 

# Land and Utilities
1) Does your business require land ?*
option: Yes/No
    if 1.1 = "Yes", then
    1.2) Do you possess enough land for business ?*
    option: Yes/No
        if 1.2 = "Yes", then

        1.3) Specify the nature of land you possess ?*
        option: Agriculture Land/ Industrial Land/ Residential Land/ Other  
        if 1.3 = "Industrial Land", then
            1.4) Does your land fall under MIDC jurisdiction ?*
            option: Yes/No
        
    if 1.1 = "No", then
    1.5) Do you want to procure MIDC land ?*
    option: Yes/No

1.6) Select the electricity requirement of your establishment ?*
option: LT Connection/ HT Connection/ Temporary Connection

1.7) Will you install DG set at your establishment ?*
option: Yes/No

1.8) Will you deploy lift at your establishment ?*
option: Yes/No

# Incorporation
2) Is your entity registered ?*
option: Yes/No

2.1) Indicate the type of entity you want to register ?*
option: Partnership firm/ Co-Operative Society/ Others

2.2) Please select the nature of your entity / company ?*
option: Manufacturing/ Services/ Trade

    if 2.2 = "Services", then
    2.3) Select type of service industry ?*
    option: IT/ Other

2.4) Please select type of entity ?*
option: Micro/ Small/ Medium/ Large

2.5) What would you want to register the company as ?*
option: Indian Company/ Foreign Company

# Factory Related Clearance
3) Do you want to set up a Factory / Plant ?*
option: Yes/No

    if 3 = "Yes", then
    Select the height of the Factory / Plant ?*
    option: Less than 15 meters/ Greater than 15 meters

3.2) Select the relevant authority for the Factory / Plant site ?*
option: MIDC/ Municipal Corporation/ Municipal Council
    

# Labour Related Approvals
4) No. of Contract labourers employed ?*
option: 20 or more/ Less than 20

4.1) Do you want to employ contract labourers ?*
option: Yes/No

4.1) No. of employees in your establishment ?*
option: Less than 10/ Greater than 10 - Less than 20/ 20 or more

4.2) No. of migrant workers employed at your establishment ?*
option: Less than 5/ More than 5

4.3) No. of Motor Transport workers employed at your establishment ?*
option: Less than 5/ More than 5

# Boiler Related Approvals
5) Are you boiler manufacturer ?*
option: Yes/No
        if 5 = "No", then
        5.1) Will your enterprise requires a boiler ?*
        option: Yes/No

# Environment Related Clearance
6) What sector does your business fall under ?*
option: Red category/ Orange category/ Green category/ White category

6.1) Type of waste generated at your establishment ?*
checkboxes
option: Hazardous Waste/ Bio-medical Waste/ Plastic Waste/ E-Waste/ Solid Waste

6.2) Will there be Tree felling / cutting ?*
option: Yes/No

# Other Approvals
7) Does your business entail sale/local consumption or manufacture liquor within your premise ?*
option: Sale / Local Consumption/ Manufacture/ Both/ NA

7.1) Do you wish to possess or use rectified spirit or any medicinal, industrial, scientific, educational or any other similar purpose ?*
option: Yes/No

7.2) Does your business entail sale or manufacture of drugs ?*
option: Sale/ Manufacture/ NA

7.3) Do you intend to manufacture, repair or deal with weights & measures ?*
option: Manufacture/ Repair/ Dealer/ NA

7.4) Does your business entail packaging of goods or commodities ?*
option: Yes/No


create upload docuements button in forms to take more information and save it into a folder where submittion file is stored also create a sub folder of using id.

{
    "key": "registration_document",
    "label": "Upload the registration document of your entity / company. like SHOP ACT.",
    "type": "file",
    "required": true,
    "validation": { "fileType": ["application/pdf", "image/jpeg", "image/png"] }
},
{
    "key": "tax_documents",
    "label": "Upload the tax documents of your entity / company. like PAN, GST, etc.",
    "type": "file",
    "required": true,
    "validation": { "fileType": ["application/pdf", "image/jpeg", "image/png"] }
}

