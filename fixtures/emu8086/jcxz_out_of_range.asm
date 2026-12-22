org 100h
start:
jcxz near1
near1:
jcxz far1
jcxz short far1
jcxz a
db 127 dup(90h)
a: nop
db 124 dup(90h)
jcxz a
far1:
jcxz c
db 128 dup(90h)
c: jcxz start
ret
